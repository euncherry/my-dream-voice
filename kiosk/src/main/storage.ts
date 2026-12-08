/**
 * src/main/storage.ts — 세션 폴더 · 파일 저장 규칙
 *
 * 저장 규칙
 *   <dataRoot>/<sessionId>/
 *     audio/   01_police.wav · 02_police.wav    ← 16kHz 모노 16bit (타깃 문장 순번)
 *              01-2_police.wav                  ← 만 4세는 어절 순번을 붙인다
 *              01_police_retry.wav              ← 다시 말한 녹음 (판단 직후 안 쓰는 쪽을 지운다)
 *     photo/   cut_01.jpg ... cut_04.jpg        ← 카메라 원본
 *     video/   capture.webm                     ← 촬영 장면 영상 (P-07 재생용 · 서버로 보내지 않는다)
 *     output/  fourcut.png · photo_4x6.pdf
 *     result.json                               ← B · P-07 분석 결과 · 이메일 · 전송 상태 (2026-12-02 — retention.ts)
 *
 *   sessionId = <kioskId>-YYYYMMDD-HHmmss-xxxx   (예: kiosk1-20261202-143005-a1b2 · PR #2부터 기계 이름 앞머리)
 *               dev-YYYYMMDD-HHmmss-xxxx          (D-01 점검용 — 손님 회차가 아니다)
 *
 * ⚠️ 회차 정리 (2026-12-02 — SPEC §10-2 · PAGE_SPEC M-03)
 *    M-03 · 새 손님: result.json이 있는 B 회차는 photo/ · video/ · PDF만 지우고 목소리 · 네컷 · result.json은
 *    보관 일수까지 남긴다 (finishSession). 그 밖(A · P-07 전에 끝난 B)은 폴더째 지운다.
 *    보관 일수가 지난 회차 · 끝까지 못 간 회차는 retention.ts가 앱을 켤 때 · 새 손님 · 1시간 간격으로 지운다.
 *    D-01에서 만든 dev- 세션은 WAV 샘플 채집용이라 지우지 않는다.
 *
 * 2026-12-02 결정 (목소리 서버 전송 · 리포트 PDF는 키오스크가) — 녹음 전송은 2026-12-03 · PDF는 2026-12-04 넣음
 *    · audio/ 의 남긴 녹음(문장마다 1개 · 최대 2개)은 B모드 P-07에서 서버로도 보낸다 (예전: 목소리는 기기 밖으로 나가지 않는다).
 *      보내는 것은 result.json에 적힌 파일뿐이다 — audio/ 에 다른 .wav가 남아 있어도 보내지 않는다 (reportAudio.ts).
 *      서버로 보낼 때의 파일 이름은 line_1.wav · line_2.wav (서버 API 설명) — 기기 안의 이름(01_police.wav …)은 그대로다.
 *      기기 보관(최대 3일 뒤 자동 삭제)은 바뀌지 않는다. 버린 녹음(안 쓰는 쪽)은 보내지 않는다.
 *    · 보호자 리포트 PDF는 키오스크가 만들되 이 폴더에 남기지 않는다 — 보낼 때 메모리에서 만들고, 다시 보낼 때는
 *      result.json으로 다시 만든다 (main/reportPdf.ts · 2026-12-04).
 */

import { app } from 'electron'
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { measurePcm, noiseSummary } from './acoustic'
import type {
  DspFlags,
  SavePhotoRequest,
  SaveVideoRequest,
  SaveWavRequest,
  SavedFile,
  SessionPaths,
} from '../shared/types'

/** 분석 입력 규격 — SPEC §3-3 (16kHz 모노 WAV) */
export const TARGET_SAMPLE_RATE = 16_000

let dataRoot = ''

export function getDataRoot(): string {
  return dataRoot
}

/** 기본 저장 위치 — 개발 실행은 프로젝트 옆(WAV 샘플을 꺼내기 쉽게), 설치판은 userData(숨김 폴더 AppData) 아래 */
export function defaultDataRoot(): string {
  return app.isPackaged
    ? join(app.getPath('userData'), 'sessions')
    : join(app.getAppPath(), 'sessions')
}

/**
 * 앱 시작 때 한 번 — 저장 폴더를 정한다. 순서: MDV_DATA_DIR → 관리자 화면에서 고른 폴더(settings.json) → 기본 위치.
 * 고른 폴더를 쓸 수 없으면(디스크가 빠짐 등) 기본 위치로 돌아간다 — 손님을 막지 않는다.
 */
export async function ensureDataRoot(chosen?: string): Promise<string> {
  const candidates = [process.env['MDV_DATA_DIR'], chosen, defaultDataRoot()].filter(
    (d): d is string => typeof d === 'string' && d.trim() !== '',
  )
  for (const dir of candidates) {
    try {
      await mkdir(dir, { recursive: true })
      dataRoot = resolve(dir)
      return dataRoot
    } catch (e) {
      console.warn(`[storage] 저장 폴더를 쓸 수 없음 — ${dir} · ${(e as Error).message}`)
    }
  }
  throw new Error('저장 폴더를 만들 수 없습니다')
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0')
}

function makeSessionId(prefix?: string, now = new Date()): string {
  const d = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
  const t = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  const id = `${d}-${t}-${randomBytes(2).toString('hex')}`
  // D-01은 'dev' — 채집한 WAV 샘플은 M-03 폐기 대상이 아니다
  const safe = prefix?.replace(/[^a-z0-9]/gi, '').slice(0, 8)
  return safe ? `${safe}-${id}` : id
}

export function pathsFor(sessionId: string): SessionPaths {
  const root = join(dataRoot, sessionId)
  return {
    sessionId,
    root,
    audioDir: join(root, 'audio'),
    photoDir: join(root, 'photo'),
    videoDir: join(root, 'video'),
    outputDir: join(root, 'output'),
  }
}

/** D-01 점검 세션의 앞머리 — 손님 회차가 아니다 (지우지 않는다 · 보관 목록에 없다) */
export const DEV_PREFIX = 'dev'

/** 진행 중인 손님 회차 — 정리 · 다시 보내기가 건드리지 않는다 */
let activeSessionId: string | null = null

export function getActiveSessionId(): string | null {
  return activeSessionId
}

/**
 * 새 손님을 받기 직전에 부른다 — 손님 회차는 한 번에 하나뿐이라, 그때까지 "진행 중"으로 남아 있던 회차는 끝난 것이다
 * (화면이 정리를 못 부르고 넘어온 경우 — 새로 고침 등). 그래야 바로 뒤의 정리가 그 회차도 살펴본다.
 */
export function clearActiveSession(): void {
  activeSessionId = null
}

/**
 * 새 회차 폴더. 손님 회차는 한 번에 하나뿐이다.
 * 이전 회차 정리 · 남은 폴더 정리는 부르는 쪽(ipc → retention.runCleanup)이 먼저 한다.
 */
export async function beginSession(prefix?: string): Promise<SessionPaths> {
  const paths = pathsFor(makeSessionId(prefix))
  // 폴더를 만들기 **전에** 진행 중으로 올린다 — 그 사이에 도는 정리가 갓 만든 빈 폴더를 "끝까지 못 간 회차"로 지우지 않게
  if (prefix !== DEV_PREFIX) activeSessionId = paths.sessionId
  await mkdir(paths.audioDir, { recursive: true })
  await mkdir(paths.photoDir, { recursive: true })
  await mkdir(paths.videoDir, { recursive: true })
  await mkdir(paths.outputDir, { recursive: true })
  return paths
}

/** 회차 폴더 이름에서 날짜를 읽는다 — 손님 회차가 아니면(dev- · 다른 폴더) null */
const GUEST_DIR = /^(?:([a-z0-9]{1,8})-)?(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-[0-9a-f]{4}$/i

export function parseGuestDir(name: string): { startedAt: Date } | null {
  const m = GUEST_DIR.exec(name)
  if (!m || m[1]?.toLowerCase() === DEV_PREFIX) return null
  const [y, mo, d, h, mi, s] = m.slice(2).map(Number) as [number, number, number, number, number, number]
  return { startedAt: new Date(y, mo - 1, d, h, mi, s) }
}

/** B 회차의 분석 결과 파일 — 있으면 보관 대상 (retention.ts) */
export const RESULT_FILE = 'result.json'

export function resultPathFor(sessionId: string, root = dataRoot): string {
  return join(root, sessionId, RESULT_FILE)
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/** 렌더러가 넘긴 sessionId 가 폴더 이름 하나인지 확인한다 ('.' · '..' · 경로 구분자 · 빈 값 거부) */
export function assertSessionId(sessionId: string, what: string): void {
  if (typeof sessionId !== 'string' || !/^[\w-]+$/.test(sessionId)) {
    throw new Error(`${what}: 잘못된 sessionId (${String(sessionId)})`)
  }
}

/** 렌더러가 넘긴 경로가 세션 폴더(dataRoot) 안인지 확인하고 정규화한다 */
export function insideDataRoot(path: string, what: string): string {
  const full = resolve(String(path))
  if (!full.startsWith(resolve(dataRoot) + sep)) {
    throw new Error(`${what}: 세션 폴더 밖의 파일입니다 (${path})`)
  }
  return full
}

/** Windows는 백신 · 색인이 파일을 잠깐 잡고 있으면 삭제가 실패한다 — 몇 번 다시 해 본다 */
const RM_OPTIONS = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 } as const

/** 폴더 하나를 통째로 지운다 (D-01 등) */
export async function purgeSession(sessionId: string): Promise<void> {
  assertSessionId(sessionId, 'purgeSession')
  await rm(join(dataRoot, sessionId), RM_OPTIONS)
  if (activeSessionId === sessionId) activeSessionId = null
}

/** 폴더를 지운다 (root는 지금 저장 폴더 또는 예전 저장 폴더) — retention.ts가 쓴다 */
export async function removeSessionDir(root: string, sessionId: string): Promise<void> {
  assertSessionId(sessionId, 'removeSessionDir')
  await rm(join(root, sessionId), RM_OPTIONS)
}

/**
 * M-03 · 새 손님 — 회차 정리 (2026-12-02 · SPEC §10-2)
 *   result.json 있음 (B · P-07까지 감) → 개별 사진(photo/) · 촬영 영상(video/) · 인쇄용 PDF만 지운다.
 *                                        목소리(audio/) · 네컷(output/fourcut.png) · result.json은 보관 일수까지.
 *   없음 (A · P-07 전에 끝난 B)         → 폴더째 지운다.
 */
export async function finishSession(sessionId: string): Promise<void> {
  assertSessionId(sessionId, 'finishSession')
  if (activeSessionId === sessionId) activeSessionId = null
  const paths = pathsFor(sessionId)
  if (!(await exists(paths.root))) return

  if (!(await exists(resultPathFor(sessionId)))) {
    await rm(paths.root, RM_OPTIONS)
    return
  }
  await stripTransient(dataRoot, sessionId)
}

/** 보관 회차의 네컷 — output/ 에서 이것만 남긴다 */
const KEPT_OUTPUT_FILE = 'fourcut.png'

/**
 * 보관 회차에 남기지 않는 것을 지운다 — 개별 사진(photo/) · 촬영 영상(video/) · output/ 의 네컷 말고 전부(인쇄용 PDF 등).
 * 여러 번 불러도 된다. 하나가 실패해도 나머지를 계속 지운다 (Windows — 백신 · 색인이 잠깐 잡고 있을 수 있다).
 * M-03(finishSession)과 retention.runCleanup이 부른다 — P-07 직후 앱이 꺼져 M-03 정리를 못 한 회차도
 * 다음 정리 때 여기서 지워진다 (그대로면 개별 사진 · 영상이 보관 일수 내내 남는다).
 * @returns 지우지 못한 것이 있으면 false
 */
export async function stripTransient(root: string, sessionId: string): Promise<boolean> {
  assertSessionId(sessionId, 'stripTransient')
  const dir = join(root, sessionId)
  let clean = true
  for (const sub of ['photo', 'video']) {
    try {
      await rm(join(dir, sub), RM_OPTIONS)
    } catch (e) {
      clean = false
      console.warn(`[storage] ${sessionId}/${sub} 삭제 실패 — ${(e as Error).message}`)
    }
  }
  let names: string[] = []
  try {
    names = await readdir(join(dir, 'output'))
  } catch {
    /* output/ 이 없으면 지울 것도 없다 */
  }
  for (const name of names) {
    if (name.toLowerCase() === KEPT_OUTPUT_FILE) continue
    try {
      await rm(join(dir, 'output', name), RM_OPTIONS)
    } catch (e) {
      clean = false
      console.warn(`[storage] ${sessionId}/output/${name} 삭제 실패 — ${(e as Error).message}`)
    }
  }
  return clean
}

// ────────────────────────────────────────────────────────────
// 리샘플링 → 16kHz (렌더러가 아니라 여기서 — CLAUDE.md 금지사항 2)
// ────────────────────────────────────────────────────────────

/**
 * windowed-sinc 보간 리샘플러.
 * 단순 선형 보간은 다운샘플 시 에일리어싱이 생겨 발음 분석 입력으로 부적절하다.
 */
function resample(input: Float32Array, srcRate: number, dstRate: number): Float32Array {
  if (srcRate === dstRate) return input

  const ratio = srcRate / dstRate
  const outLength = Math.floor(input.length / ratio)
  const out = new Float32Array(outLength)

  // 다운샘플 시에는 컷오프를 낮춰(=커널을 늘려) 저역통과 역할을 겸하게 한다
  const cutoff = ratio > 1 ? 1 / ratio : 1
  const zeroCrossings = 8
  const halfWidth = Math.ceil(zeroCrossings / cutoff)

  const sinc = (x: number): number => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x))
  // Blackman window
  const window = (x: number): number => {
    const t = (x + zeroCrossings) / (2 * zeroCrossings)
    return 0.42 - 0.5 * Math.cos(2 * Math.PI * t) + 0.08 * Math.cos(4 * Math.PI * t)
  }

  for (let i = 0; i < outLength; i++) {
    const center = i * ratio
    const start = Math.floor(center) - halfWidth
    const end = Math.floor(center) + halfWidth

    let sum = 0
    let norm = 0
    for (let j = start; j <= end; j++) {
      if (j < 0 || j >= input.length) continue
      const dist = (j - center) * cutoff
      if (Math.abs(dist) > zeroCrossings) continue
      const w = sinc(dist) * window(dist)
      sum += input[j]! * w
      norm += w
    }
    out[i] = norm !== 0 ? sum / norm : 0
  }

  return out
}

function floatToPcm16(samples: Float32Array): Buffer {
  const buf = Buffer.allocUnsafe(samples.length * 2)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!))
    buf.writeInt16LE(Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), i * 2)
  }
  return buf
}

/** 16bit 모노 PCM WAV (RIFF) */
function wavContainer(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44)
  const channels = 1
  const bitsPerSample = 16
  const byteRate = (sampleRate * channels * bitsPerSample) / 8
  const blockAlign = (channels * bitsPerSample) / 8

  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16) // fmt chunk size
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(channels, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(byteRate, 28)
  header.writeUInt16LE(blockAlign, 32)
  header.writeUInt16LE(bitsPerSample, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)

  return Buffer.concat([header, pcm])
}

function dspSuffix(dsp: DspFlags): string {
  // D-01의 on/off 비교 녹음을 파일명으로 구분한다.
  // 본 플로우(P-05)는 항상 전부 false이므로 접미사가 붙지 않는다.
  const on = [
    dsp.noiseSuppression && 'ns',
    dsp.echoCancellation && 'ec',
    dsp.autoGainControl && 'agc',
  ].filter(Boolean)
  return on.length ? `_dsp-${on.join('-')}` : ''
}

function wavFileName(req: SaveWavRequest): string {
  if (!Number.isInteger(req.lineIndex) || req.lineIndex < 0) {
    throw new Error(`saveWav: 잘못된 문장 순번 (${req.lineIndex})`)
  }
  // 만 4세는 어절 순번을 붙인다 — 01-2_police.wav
  const part = Number.isInteger(req.partIndex) ? `-${req.partIndex! + 1}` : ''
  const job = String(req.jobId).replace(/[^a-z]/gi, '')
  const retry = req.retry ? '_retry' : ''
  return `${pad(req.lineIndex + 1)}${part}_${job}${retry}${dspSuffix(req.dsp)}.wav`
}

export async function saveWav(req: SaveWavRequest): Promise<SavedFile> {
  assertSessionId(req.sessionId, 'saveWav')
  const paths = pathsFor(req.sessionId)
  await mkdir(paths.audioDir, { recursive: true })

  const source = new Float32Array(req.pcm)
  const resampled = resample(source, req.sampleRate, TARGET_SAMPLE_RATE)
  const wav = wavContainer(floatToPcm16(resampled), TARGET_SAMPLE_RATE)

  const filePath = join(paths.audioDir, wavFileName(req))
  await writeFile(filePath, wav)

  // 디스크에 쓴 것과 같은 16kHz PCM으로 음향 특성을 잰다 (D-01 표 · 무음 확인)
  const quality = measurePcm(resampled, TARGET_SAMPLE_RATE, req.lineIndex)
  // 잡음 진단 — 키오스크 실기 로그용 (2026-12-04). 파일 이름 · 길이 · 크기 값만 — 받아쓴 글자는 없다
  try {
    console.log(
      `[audio] ${wavFileName(req)} ${(resampled.length / TARGET_SAMPLE_RATE).toFixed(1)}s (마이크 ${req.sampleRate}Hz) · ${noiseSummary(resampled, TARGET_SAMPLE_RATE)}`,
    )
  } catch (e) {
    console.warn(`[audio] 잡음 진단 실패 — ${(e as Error).message}`)
  }

  return { path: filePath, bytes: wav.length, quality }
}

/** D-01 청음 확인 — 저장된 WAV를 그대로 되읽는다 */
export async function readWav(path: string): Promise<ArrayBuffer> {
  const full = insideDataRoot(path, 'readWav')
  if (extname(full).toLowerCase() !== '.wav') {
    throw new Error(`readWav: 세션 폴더 안의 .wav만 읽을 수 있습니다 (${path})`)
  }
  const buf = await readFile(full)
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
}

/**
 * P-05 다시 말하기 — 두 녹음 중 안 쓰게 된 쪽을 판단 직후 지운다 (SPEC §2).
 * 이미 없으면 조용히 넘어간다.
 */
export async function deleteWav(path: string): Promise<void> {
  const full = insideDataRoot(path, 'deleteWav')
  if (extname(full).toLowerCase() !== '.wav') {
    throw new Error(`deleteWav: .wav만 지울 수 있습니다 (${path})`)
  }
  await unlink(full).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e
  })
}

// ────────────────────────────────────────────────────────────
// 촬영 장면 영상 (P-06 → P-07) — 기기 안에만 둔다
// ────────────────────────────────────────────────────────────

const VIDEO_FILE = 'capture.webm'

export async function saveVideo(req: SaveVideoRequest): Promise<SavedFile> {
  assertSessionId(req.sessionId, 'saveVideo')
  const { videoDir } = pathsFor(req.sessionId)
  await mkdir(videoDir, { recursive: true })
  const filePath = join(videoDir, VIDEO_FILE)
  const bytes = Buffer.from(req.data)
  await writeFile(filePath, bytes)
  return { path: filePath, bytes: bytes.length }
}

/** P-07 재생용 — 세션 폴더 안의 촬영 영상만 되읽는다 */
export async function readVideo(path: string): Promise<ArrayBuffer> {
  const full = insideDataRoot(path, 'readVideo')
  if (extname(full).toLowerCase() !== '.webm') {
    throw new Error(`readVideo: 촬영 영상(.webm)만 읽을 수 있습니다 (${path})`)
  }
  const buf = await readFile(full)
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
}

/**
 * 네컷 합성본의 고정 경로 — 서버 전송이 읽는다 (main/server.ts)
 * 2026-12-02 결정: 남긴 녹음도 읽어 보낸다 (2026-12-03 넣음 — server.ts readKeptAudios). 리포트 PDF는 파일이 아니라 보낼 때 만든다 (reportPdf.ts)
 */
export function composedPhotoPath(sessionId: string): string {
  assertSessionId(sessionId, 'composedPhotoPath')
  return join(pathsFor(sessionId).outputDir, 'fourcut.png')
}

// ────────────────────────────────────────────────────────────
// 사진
// ────────────────────────────────────────────────────────────

function decodeDataUrl(dataUrl: string): Buffer {
  const comma = dataUrl.indexOf(',')
  if (comma < 0 || !dataUrl.startsWith('data:image/')) {
    throw new Error('savePhoto: data:image/... URL이 아닙니다')
  }
  return Buffer.from(dataUrl.slice(comma + 1), 'base64')
}

export async function savePhoto(req: SavePhotoRequest): Promise<SavedFile> {
  assertSessionId(req.sessionId, 'savePhoto')
  if (!req.composed && (!Number.isInteger(req.index) || req.index < 0 || req.index > 3)) {
    throw new Error(`savePhoto: 컷 번호는 0~3입니다 (${req.index})`)
  }
  const paths = pathsFor(req.sessionId)
  const dir = req.composed ? paths.outputDir : paths.photoDir
  await mkdir(dir, { recursive: true })

  const name = req.composed ? 'fourcut.png' : `cut_${pad(req.index + 1)}.png`
  const filePath = join(dir, name)
  const bytes = decodeDataUrl(req.dataUrl)
  await writeFile(filePath, bytes)

  return { path: filePath, bytes: bytes.length }
}

/**
 * 카메라 사이드카가 쓸 컷 파일 경로. 렌더러 입력으로 경로가 만들어지므로 여기서 검사한다.
 * 폴더까지 만들어 돌려준다.
 */
export async function preparePhotoPath(sessionId: string, index: number): Promise<string> {
  if (!/^[\w-]+$/.test(sessionId)) {
    throw new Error(`preparePhotoPath: 잘못된 sessionId (${sessionId})`)
  }
  if (!Number.isInteger(index) || index < 0 || index > 3) {
    throw new Error(`preparePhotoPath: 컷 번호는 0~3입니다 (${index})`)
  }
  const { photoDir } = pathsFor(sessionId)
  await mkdir(photoDir, { recursive: true })
  return join(photoDir, `cut_${pad(index + 1)}.jpg`)
}

const READABLE_PHOTO = new Set(['.jpg', '.jpeg', '.png'])

/** 네컷 합성·미리보기 — 세션 폴더 안의 사진만 되읽는다 */
export async function readPhoto(path: string): Promise<ArrayBuffer> {
  const full = resolve(path)
  if (!full.startsWith(resolve(dataRoot) + sep) || !READABLE_PHOTO.has(extname(full).toLowerCase())) {
    throw new Error(`readPhoto: 세션 폴더 안의 사진만 읽을 수 있습니다 (${path})`)
  }
  const buf = await readFile(full)
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
}

export async function fileSize(path: string): Promise<number> {
  return (await stat(path)).size
}
