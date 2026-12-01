/**
 * src/main/stt.ts — STT 사이드카(sidecar.py) 프로세스 관리 · 받아쓰기 · 음소 분석 명령 전송
 *
 * 카메라 사이드카(camera.ts)와 같은 패턴: spawn 한 번 · JSON Lines stdin/stdout · pending Map.
 * 모델 로드(~2–3초)는 첫 호출 때 한 번만 기다린다.
 *
 * 외부로 노출:
 *   transcribe(SttRequest) → SttResult          — ipc.ts STT_TRANSCRIBE
 *   sendAnalyze(transcript, job, age) → phonemes — analysis.ts 가 사용
 */

import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { resolve, sep } from 'node:path'
import { isSilent, measureWavFile } from './acoustic'
import { calculateCer } from './cer'
import { getDataRoot } from './storage'
import type { AgeGroup, JobId, SttRequest, SttResult } from '../shared/types'

const READY_TIMEOUT_MS = 20_000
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

function pythonExe(): string {
  return process.env['MDV_PYTHON'] ?? (process.platform === 'win32' ? 'python' : 'python3')
}

function scriptPath(): string {
  if (app.isPackaged) return join(process.resourcesPath, 'sidecar', 'sidecar.py')
  // dev: kiosk/../../../sidecar/sidecar.py → whatwecare/sidecar/sidecar.py
  return join(app.getAppPath(), '..', '..', 'sidecar', 'sidecar.py')
}

function failPending(target: Sidecar, message: string): void {
  for (const p of target.pending.values()) {
    clearTimeout(p.timer)
    p.reject(new Error(message))
  }
  target.pending.clear()
}

function startSidecar(): Promise<Sidecar> {
  return new Promise((resolve, reject) => {
    const script = scriptPath()
    if (!existsSync(script)) {
      reject(new Error(`sidecar.py가 없습니다 (${script})`))
      return
    }

    const proc = spawn(pythonExe(), [script], { windowsHide: true })
    const started: Sidecar = { proc, pending: new Map(), nextId: 1, stopping: false }

    let settled = false
    const readyTimer = setTimeout(() => {
      if (!settled) { settled = true; proc.kill(); reject(new Error('sidecar 기동 시간 초과')) }
    }, READY_TIMEOUT_MS)

    proc.stderr.on('data', (chunk: Buffer) => console.error(`[sidecar] ${chunk.toString().trimEnd()}`))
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
      if (sidecar === started) sidecar = null
      failPending(started, `sidecar 종료 (exit ${code})`)
      if (!settled) { settled = true; clearTimeout(readyTimer); reject(new Error(`sidecar 종료 (exit ${code})`)) }
    })

    proc.on('error', (e) => {
      if (!settled) { settled = true; clearTimeout(readyTimer); reject(new Error(`sidecar 실행 실패: ${e.message}`)) }
    })
  })
}

async function ensureSidecar(): Promise<Sidecar> {
  if (sidecar && sidecar.proc.exitCode !== null) sidecar = null
  if (!sidecar) sidecar = await startSidecar()
  return sidecar
}

function send(target: Sidecar, line: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const id = String(target.nextId++)
    const timer = setTimeout(() => {
      target.pending.delete(id)
      reject(new Error(`sidecar 응답 시간 초과`))
    }, COMMAND_TIMEOUT_MS)
    target.pending.set(id, { resolve, reject, timer })
    target.proc.stdin.write(`${id}|${line}\n`)
  })
}

export async function transcribe(req: SttRequest): Promise<SttResult> {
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
    console.log(`[stt] silence-check amplitudeRms=${feature.amplitudeRms.toFixed(4)} soundMs=${feature.soundMs} usable=${feature.usable}`)
    if (isSilent(feature)) {
      console.log(`[stt] → silent (Node pre-check)`)
      return done({ silent: true })
    }
  }

  const sc = await ensureSidecar()
  const res = await send(sc, `stt|${full}|${req.targetText}`)

  if (res['silent'] === true) {
    console.log(`[stt] → silent (sidecar VAD) elapsedMs=${res['elapsedMs']}`)
    return done({ silent: true })
  }

  const transcript = String(res['transcript'] ?? '')
  const cer = calculateCer(req.targetText, transcript)
  const avgConfidence = typeof res['avgConfidence'] === 'number' ? res['avgConfidence'] : 1.0
  const lowConfidence = Boolean(res['lowConfidence'])
  console.log(`[stt] target="${req.targetText}" transcript="${transcript}" CER=${cer.toFixed(3)} conf=${avgConfidence.toFixed(3)}${lowConfidence ? ' LOW' : ''} elapsedMs=${res['elapsedMs']}`)
  return done({ silent: false, transcript, cer })
}

export interface AnalyzeResult {
  retry: boolean
  /** CER — 목표 문장 대비 인식 텍스트의 오류율 (0~1) */
  cer: number
  phonemes: Record<string, boolean>
  text: string
}

export async function sendAnalyze(
  transcript: string,
  job: JobId,
  age: AgeGroup,
): Promise<AnalyzeResult> {
  const sc = await ensureSidecar()
  const res = await send(sc, `analyze|${job}|${age}|${transcript}`)
  return {
    retry: Boolean(res['retry']),
    cer: typeof res['cer'] === 'number' ? res['cer'] : 1.0,
    phonemes: (res['phonemes'] as Record<string, boolean>) ?? {},
    text: String(res['text'] ?? transcript),
  }
}

export function shutdownSidecar(): void {
  if (sidecar) {
    sidecar.stopping = true
    sidecar.proc.kill()
    sidecar = null
  }
}
