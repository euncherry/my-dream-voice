/**
 * src/main/stt.ts — STT 사이드카(sidecar.py) 프로세스 관리 · 받아쓰기 · 음소 분석 명령 전송
 *
 * 카메라 사이드카(camera.ts)와 같은 패턴: spawn 한 번 · JSON Lines stdin/stdout · pending Map.
 * 모델 로드(~2–3초)는 첫 호출 때 한 번만 기다린다.
 *
 * 2026-12-02: 사이드카를 **앱에 같이 넣는다** — PyInstaller로 묶은 sidecar.exe + 받아쓰기 모델 폴더.
 * 키오스크 PC에 파이썬 · 인터넷이 없어도 돈다 (아래 "사이드카를 무엇으로 띄우나" · sidecar/README.md).
 *
 * 외부로 노출:
 *   transcribe(SttRequest) → SttResult          — ipc.ts STT_TRANSCRIBE
 *   sendAnalyzeLine(line, transcript, job, age) → 문장 하나의 판정(소리 종류별 개수) — analysis.ts 가 사용
 */

import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { resolve, sep } from 'node:path'
import { isSilent, measureWavFile } from './acoustic'
import { calculateCer } from './cer'
import { parsePhonemeCounts, type PhonemeCount } from './phoneme'
import { getDataRoot } from './storage'
import type { AgeGroup, JobId, SttRequest, SttResult } from '../shared/types'

/**
 * 사이드카가 {"ready": true}를 낼 때까지. 개발 PC에서 묶은 exe는 3~6초 — 미니 PC의 설치 뒤 첫 실행은
 * 백신이 DLL을 훑고 모델(464MB)을 처음 읽느라 훨씬 걸릴 수 있어 넉넉히 둔다 (키오스크에서 한 번 재 볼 것).
 * 앱을 켤 때 미리 띄우므로(warmUpSidecar) 손님이 이 시간을 기다리는 일은 드물다.
 */
const READY_TIMEOUT_MS = 90_000
const COMMAND_TIMEOUT_MS = 30_000

interface Pending {
  resolve: (value: Record<string, unknown>) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

interface Sidecar {
  proc: ChildProcessWithoutNullStreams
  pending: Map<string, Pending>
  nextId: number
  stopping: boolean
}

let sidecar: Sidecar | null = null

// ── 사이드카를 무엇으로 띄우나 (2026-12-02 — 앱에 같이 넣는다) ──────────────────
//
//   묶은 exe   PyInstaller로 만든 sidecar.exe (파이썬 · faster-whisper 포함) — 키오스크 PC에 파이썬이 없어도 된다
//              설치판: <resources>/sidecar/sidecar.exe · 개발: kiosk/sidecar/dist/sidecar/sidecar.exe (npm run sidecar:build)
//   파이썬     python sidecar.py — 개발하며 sidecar.py를 고칠 때 (MDV_PYTHON으로 파이썬 경로 지정)
//
//   순서: 설치판은 exe → 파이썬, 개발 실행은 파이썬 → exe. 앞의 것이 안 뜨면(없음 · 바로 꺼짐) 다음 것을 쓴다.
//   MDV_SIDECAR=exe | python 으로 한쪽만 쓰게 할 수 있다.
//
//   모델: <sidecar>/models/faster-whisper-small 폴더가 있으면 그 경로를 MDV_WHISPER_MODEL로 넘긴다 (인터넷 불필요).
//         없으면 사이드카가 예전처럼 Hugging Face에서 받는다.

interface Launch {
  label: string
  command: string
  args: string[]
}

function sidecarDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'sidecar') : join(app.getAppPath(), 'sidecar')
}

function bundledExePath(): string {
  const exe = process.platform === 'win32' ? 'sidecar.exe' : 'sidecar'
  return app.isPackaged ? join(sidecarDir(), exe) : join(sidecarDir(), 'dist', 'sidecar', exe)
}

function pythonExe(): string {
  return process.env['MDV_PYTHON'] ?? (process.platform === 'win32' ? 'python' : 'python3')
}

function launchCandidates(): Launch[] {
  const exePath = bundledExePath()
  const script = join(sidecarDir(), 'sidecar.py')
  const exe: Launch | null = existsSync(exePath) ? { label: '묶은 exe', command: exePath, args: [] } : null
  const python: Launch | null = existsSync(script)
    ? { label: '파이썬', command: pythonExe(), args: [script] }
    : null

  const forced = process.env['MDV_SIDECAR']
  const order =
    forced === 'exe' ? [exe] : forced === 'python' ? [python] : app.isPackaged ? [exe, python] : [python, exe]
  return order.filter((l): l is Launch => l !== null)
}

function sidecarEnv(): NodeJS.ProcessEnv {
  const model = join(sidecarDir(), 'models', 'faster-whisper-small')
  return {
    ...process.env,
    // 한국어 Windows의 파이프 기본 인코딩은 cp949 — 목표 문장 · 받아쓰기가 깨지지 않게 (sidecar.py도 스스로 UTF-8로 맞춘다)
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    HF_HUB_DISABLE_SYMLINKS_WARNING: '1',
    ...(existsSync(join(model, 'model.bin')) ? { MDV_WHISPER_MODEL: model } : {}),
  }
}

/** 지난번에 뜬 방식 — 사이드카를 다시 띄울 때 안 되는 쪽을 또 기다리지 않게 */
let workingLaunch: string | null = null

/** 떠 있는 사이드카 프로세스 (띄우는 중인 것 포함) — 앱을 끌 때 모두 끝낸다 */
const liveProcs = new Set<ChildProcessWithoutNullStreams>()

function failPending(target: Sidecar, message: string): void {
  for (const p of target.pending.values()) {
    clearTimeout(p.timer)
    p.reject(new Error(message))
  }
  target.pending.clear()
}

function startSidecar(launch: Launch): Promise<Sidecar> {
  return new Promise((resolve, reject) => {
    const proc = spawn(launch.command, launch.args, {
      windowsHide: true,
      cwd: sidecarDir(),
      env: sidecarEnv(),
    })
    liveProcs.add(proc)
    const started: Sidecar = { proc, pending: new Map(), nextId: 1, stopping: false }

    let settled = false
    const readyTimer = setTimeout(() => {
      if (!settled) { settled = true; proc.kill(); reject(new Error('sidecar 기동 시간 초과')) }
    }, READY_TIMEOUT_MS)

    // stderr는 꼭 읽어 낸다 — 안 읽으면 파이프가 찼을 때 사이드카가 멈춘다. setEncoding: 한글이 조각 경계에서 깨지지 않게
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', (chunk: string) => console.error(`[sidecar] ${chunk.trimEnd()}`))
    proc.stdin.on('error', (e) => console.error(`[sidecar] stdin: ${e.message}`))

    createInterface({ input: proc.stdout }).on('line', (line) => {
      let msg: Record<string, unknown>
      try { msg = JSON.parse(line) as Record<string, unknown> } catch { return }

      if (msg['ready'] === true) {
        if (settled) return
        settled = true
        clearTimeout(readyTimer)
        resolve(started)
        return
      }

      const id = msg['id'] as string | undefined
      if (!id) return
      const p = started.pending.get(id)
      if (!p) return
      started.pending.delete(id)
      clearTimeout(p.timer)
      if ('error' in msg) p.reject(new Error(String(msg['error'])))
      else p.resolve(msg)
    })

    proc.on('exit', (code) => {
      liveProcs.delete(proc)
      const wasReady = settled && sidecar === started
      if (sidecar === started) sidecar = null
      failPending(started, `sidecar 종료 (exit ${code})`)
      if (!settled) { settled = true; clearTimeout(readyTimer); reject(new Error(`sidecar 종료 (exit ${code})`)) }
      // 돌던 사이드카가 죽었다 — 다음 손님의 첫 문장이 켜지는 시간에 걸리지 않게 뒤에서 다시 띄워 둔다
      if (wasReady && !started.stopping) scheduleRewarm()
    })

    proc.on('error', (e) => {
      liveProcs.delete(proc)
      if (!settled) { settled = true; clearTimeout(readyTimer); reject(new Error(`sidecar 실행 실패: ${e.message}`)) }
    })
  })
}

/** 후보를 차례로 띄워 본다 — 처음 뜨는 것을 쓴다 */
async function startFirstWorking(): Promise<Sidecar> {
  const candidates = launchCandidates()
  if (candidates.length === 0) {
    throw new Error(`사이드카가 없습니다 — sidecar.exe · sidecar.py 둘 다 없음 (${sidecarDir()})`)
  }
  // 지난번에 뜬 방식을 맨 앞으로
  candidates.sort((a, b) => Number(b.label === workingLaunch) - Number(a.label === workingLaunch))

  const errors: string[] = []
  for (const launch of candidates) {
    const startedAt = Date.now()
    try {
      const started = await startSidecar(launch)
      workingLaunch = launch.label
      console.log(`[sidecar] ${launch.label}로 시작 (${Date.now() - startedAt}ms) — ${launch.command}`)
      return started
    } catch (e) {
      errors.push(`${launch.label}: ${(e as Error).message}`)
      console.warn(`[sidecar] ${launch.label}로 시작 실패 — ${(e as Error).message}`)
    }
  }
  throw new Error(`사이드카 시작 실패 — ${errors.join(' / ')}`)
}

/** 띄우는 중인 것 — 받아쓰기 요청이 겹쳐 와도 사이드카는 하나만 띄운다 */
let starting: Promise<Sidecar> | null = null

async function ensureSidecar(): Promise<Sidecar> {
  // 끝내라고 한 것(응답 없음)은 아직 안 끝났어도 쓰지 않는다 — 바로 이어지는 다시 분석이 죽는 중인 쪽으로 가지 않게 (2026-12-04)
  if (sidecar && (sidecar.proc.killed || sidecar.proc.exitCode !== null)) sidecar = null
  if (sidecar) return sidecar
  if (!starting) {
    starting = startFirstWorking()
      .then((started) => {
        sidecar = started
        return started
      })
      .finally(() => {
        starting = null
      })
  }
  return starting
}

/**
 * 앱을 켤 때 미리 띄워 둔다 — 사이드카가 뜨는 데 3~10초(모델 읽기 · 백신 검사)가 걸려,
 * 그대로면 그날 첫 손님의 첫 문장이 P-05의 받아쓰기 제한 시간(8초)에 걸려 "통과"로 넘어갈 수 있다.
 * 실패해도 조용히 넘어간다 — 받아쓰기를 처음 부를 때 다시 띄워 본다.
 */
export function warmUpSidecar(): void {
  void ensureSidecar().catch((e: unknown) => {
    console.warn(`[sidecar] 미리 띄우기 실패 — ${(e as Error).message}`)
  })
}

/** 죽은 사이드카를 뒤에서 다시 띄운다 — 계속 죽는 경우 끝없이 돌지 않게 5분에 3번까지 */
const REWARM_DELAY_MS = 2_000
const REWARM_WINDOW_MS = 5 * 60_000
const REWARM_MAX = 3
let rewarmTimes: number[] = []
let quitting = false

function scheduleRewarm(): void {
  if (quitting) return
  const now = Date.now()
  rewarmTimes = rewarmTimes.filter((t) => now - t < REWARM_WINDOW_MS)
  if (rewarmTimes.length >= REWARM_MAX) {
    console.warn('[sidecar] 계속 꺼진다 — 다시 띄우기를 멈춘다 (다음 받아쓰기 때 다시 시도)')
    return
  }
  rewarmTimes.push(now)
  setTimeout(() => {
    if (!quitting) warmUpSidecar()
  }, REWARM_DELAY_MS).unref()
}

/** 사이드카로 보내는 글자 — 한 줄 프로토콜이라 줄바꿈을 빼 둔다 */
function oneLine(text: string): string {
  return text.replace(/[\r\n]+/g, ' ')
}

function send(target: Sidecar, line: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const id = String(target.nextId++)
    const timer = setTimeout(() => {
      target.pending.delete(id)
      reject(new Error(`sidecar 응답 시간 초과`))
      // 멈춘 사이드카는 끝낸다 — 한 줄씩 차례로 처리하므로, 그대로 두면 뒤의 요청이 전부 그 뒤에 줄 서서 시간 초과가 된다.
      // (exit 처리에서 남은 요청을 실패로 돌리고, 뒤에서 새로 띄운다)
      console.warn('[sidecar] 응답이 없다 — 끝내고 다시 띄운다')
      target.proc.kill()
    }, COMMAND_TIMEOUT_MS)
    target.pending.set(id, { resolve, reject, timer })
    target.proc.stdin.write(`${id}|${line}\n`)
  })
}

export function transcribe(req: SttRequest): Promise<SttResult> {
  return transcribeWith(req, ensureSidecar)
}

/**
 * P-07 분석에서 다시 받아쓰기 (2026-12-06) — P-05에서 받아쓰기가 8초 안에 안 끝나 글자 없이 넘어간 녹음.
 * P-05와 같은 받아쓰기지만 **maxWaitMs 안에 끝나지 않으면 기다리기를 그만두고 던진다** (사이드카가 뜨기를 기다리는 시간 포함) —
 * B는 분석이 끝나야 인쇄하므로 기동 한도(90초) · 명령 한도(30초)만큼 서 있지 않게.
 * 그만둔 요청은 사이드카가 마저 끝내고 결과는 버려진다 (사이드카를 끄지는 않는다 — 끄면 바로 뒤의 판정이 다시 뜨기를 기다린다).
 */
export function transcribeForAnalysis(req: SttRequest, maxWaitMs: number): Promise<SttResult> {
  const work = transcribeWith(req, () => sidecarWithin(Math.min(ANALYZE_START_WAIT_MS, maxWaitMs)))
  work.catch(() => undefined) // 기다리기를 그만둔 뒤에 실패해도 처리 안 된 거부로 남지 않게
  let timer: NodeJS.Timeout | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`다시 받아쓰기가 ${maxWaitMs}ms 안에 끝나지 않았다`)), maxWaitMs)
  })
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer))
}

async function transcribeWith(req: SttRequest, getSidecar: () => Promise<Sidecar>): Promise<SttResult> {
  const startedAt = Date.now()
  const done = (result: Omit<SttResult, 'elapsedMs' | 'mock'>): SttResult => ({
    ...result,
    elapsedMs: Date.now() - startedAt,
    mock: false,
  })

  const full = resolve(req.wavPath)
  if (!full.startsWith(resolve(getDataRoot()) + sep) || !full.toLowerCase().endsWith('.wav')) {
    throw new Error(`transcribe: 세션 폴더 안의 .wav만 받아쓸 수 있습니다 (${req.wavPath})`)
  }

  const skipSilence = req.mock?.skipSilenceCheck === true
  if (!skipSilence) {
    const feature = await measureWavFile(full, 0)
    console.log(
      `[stt] silence-check amplitudeRms=${feature.amplitudeRms.toFixed(4)} soundMs=${feature.soundMs} usable=${feature.usable} 바닥=${feature.floorDb ?? '모름'}dB 기준=${feature.soundStartDb ?? '?'}dB`,
    )
    if (isSilent(feature)) {
      console.log(`[stt] → silent (Node pre-check)`)
      return done({ silent: true })
    }
  }

  const sc = await getSidecar()
  const res = await send(sc, `stt|${full}|${oneLine(req.targetText)}`)

  if (res['silent'] === true) {
    console.log(`[stt] → silent (sidecar VAD) elapsedMs=${res['elapsedMs']}`)
    return done({ silent: true })
  }

  const transcript = String(res['transcript'] ?? '')
  const cer = calculateCer(req.targetText, transcript)
  const avgConfidence = typeof res['avgConfidence'] === 'number' ? res['avgConfidence'] : 1.0
  const lowConfidence = Boolean(res['lowConfidence'])
  // ⚠️ 받아쓴 글자는 설치판 로그에 쓰지 않는다 (아이 말 — 보관 · 삭제 규칙 밖에 남는다). 개발 실행에서만 보인다
  console.log(
    `[stt] CER=${cer.toFixed(3)} conf=${avgConfidence.toFixed(3)}${lowConfidence ? ' LOW' : ''} elapsedMs=${res['elapsedMs']}` +
      (app.isPackaged ? '' : ` target="${req.targetText}" transcript="${transcript}"`),
  )
  return done({ silent: false, transcript, cer })
}

// 소리 종류별 개수 { detected, expected } — 2026-12-02 PR #5. 모양과 판정은 phoneme.ts에 있다
export type { PhonemeCount }

export interface AnalyzeResult {
  retry: boolean
  /** CER — 목표 문장 대비 인식 텍스트의 오류율 (0~1) */
  cer: number
  phonemes: Record<string, PhonemeCount>
  text: string
}

/**
 * P-07 분석이 사이드카가 뜨기를 기다리는 한도 — 분석(글자 비교)은 금방 끝나는 일인데, 사이드카가 안 떠 있으면
 * 기동 한도(90초)만큼 '분석 중'에 서 있게 된다 (B는 분석이 끝나야 인쇄한다). 넘으면 분석 실패로 보고 인쇄로 넘어간다
 * (인쇄하는 동안 한 번 더 분석한다 — 2026-12-04 · P07AnalyzePrint).
 */
const ANALYZE_START_WAIT_MS = 25_000

function sidecarWithin(ms: number): Promise<Sidecar> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`사이드카가 ${ms}ms 안에 준비되지 않았다`)), ms)
    ensureSidecar().then(
      (sc) => {
        clearTimeout(timer)
        resolve(sc)
      },
      (e: Error) => {
        clearTimeout(timer)
        reject(e)
      },
    )
  })
}

/** 문장 하나의 받아쓰기를 판정한다 — line은 시나리오의 문장 번호(0 · 1). sidecar.py analyze_line */
export async function sendAnalyzeLine(
  line: number,
  transcript: string,
  job: JobId,
  age: AgeGroup,
): Promise<AnalyzeResult> {
  const sc = await sidecarWithin(ANALYZE_START_WAIT_MS)
  const res = await send(sc, `analyze_line|${job}|${age}|${line}|${oneLine(transcript)}`)
  return {
    retry: Boolean(res['retry']),
    cer: typeof res['cer'] === 'number' ? res['cer'] : 1.0,
    // 모양이 다르면(예전 사이드카 — 값이 true / false) 던진다. 조용히 '살펴보지 못함'이 되지 않게 (phoneme.ts)
    phonemes: parsePhonemeCounts(res['phonemes']),
    text: String(res['text'] ?? transcript),
  }
}

export function shutdownSidecar(): void {
  quitting = true
  if (sidecar) sidecar.stopping = true
  sidecar = null
  for (const proc of liveProcs) proc.kill()
  liveProcs.clear()
}
