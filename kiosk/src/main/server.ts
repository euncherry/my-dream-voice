/**
 * src/main/server.ts — 백엔드 서버와 주고받기 (B모드에서만 쓴다 — A모드는 인터넷을 쓰지 않는다)
 *
 * P-02a  이메일 확인 후 로컬 저장 (서버 호출 없음 — 카카오 로그인 돌아오면 여기에 복구)
 * P-07   complete 한 번으로 photo + pdf + audios + data(email 포함) 전송
 * M-03   closeSession — 서버 엔드포인트 없음 · no-op
 *
 * 2026-12-02 결정 (목소리 서버 전송 · 리포트 PDF는 키오스크가): 같은 complete 요청에 남긴 녹음(multipart `audios` · 선택 ·
 *   문장마다 1개 · 최대 2개 · 파일 이름 line_1.wav · line_2.wav)과 키오스크가 만든 보호자 리포트 PDF(multipart `pdf` · 서버 필수)도
 *   싣는다 (예전: photo + data만 · 원본 WAV 전송 금지 · PDF는 서버가 만든다).
 *   · 녹음 — 2026-12-03 넣었다 (PR #5 + 고침): 회차 기록(result.json)에 "남긴 녹음"으로 적힌 것만 보낸다 (reportAudio.ts)
 *   · PDF — ⏳ 아직 빈(0바이트) 자리 표시만 보낸다. 리포트 PDF 만들기는 V2_BUILD_CHECKLIST 10단계
 *   · 리포트 문구(reportText)는 서버로 보내지 않는다 (2026-12-02 사용자 — 서버 필드 표에 없다 · 2026-12-03 뺌). PDF 재료로 기기에만 둔다
 *   여전히 보내지 않는 것: 개별 사진 4장 · 촬영 영상 · 인식된 글자 · 점수 · 버린 녹음 (2026-12-02 사용자 확인 — 점수는 보내지 않는다).
 *
 * 어디로 보내나 — config.ts serverUrl(): 진짜 서버(HTTP)로 보낼 때만 주소가 있고, 없으면 가짜 서버(mock).
 *   설치판은 설정 파일대로 · 개발 실행은 늘 가짜로 시작하고 개발용 띠의 서버 스위치로 바꾼다 (2026-12-03).
 *   설치판에 주소가 없으면 가짜로 보내지 않고 실패로 남긴다 (sendReport).
 */

import { app, nativeImage } from 'electron'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { REPORT_SEND_TIMEOUT_MS } from '../shared/constants'
import { kioskId, serverUrl } from './config'
import { MockNetworkError, mockBackend } from './mock/server'
import { keptAudios, looksLikeWav } from './reportAudio'
import { assertSessionId, composedPhotoPath, fileSize, getDataRoot, resultPathFor } from './storage'
import type {
  OpenSessionRequest,
  OpenSessionResult,
  ReportPayload,
  SendReportRequest,
  SendReportResult,
  ServerFailReason,
  ServerTarget,
} from '../shared/types'

/** 서버가 해 주는 일 — mock 전용 (HTTP 경로는 sendReportHttp가 직접 처리) */
interface Backend {
  openSession(email: string): Promise<{ sessionToken: string }>
  sendReport(payload: ReportPayload): Promise<void>
  closeSession(sessionToken: string): Promise<void>
}

const backend: Backend = mockBackend


class TimeoutError extends Error {}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(`${ms}ms 초과`)), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: Error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

function failure(e: unknown): { ok: false; reason: ServerFailReason; error: string } {
  const err = e as Error
  const reason: ServerFailReason =
    // 'TimeoutError' 이름 — fetch에 건 AbortSignal.timeout이 먼저 끊었을 때 (DOMException)
    err instanceof TimeoutError || err.name === 'TimeoutError'
      ? 'timeout'
      : err instanceof MockNetworkError || err.name === 'TypeError'
        ? 'offline'
        : err instanceof NotSendableError
          ? 'rejected'
          : 'server'
  return { ok: false, reason, error: err.message }
}

// ── P-02a ────────────────────────────────────────────────────

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * 이메일 형식만 검사하고 로컬 토큰을 돌려준다 — 서버 호출 없음.
 * 카카오 로그인이 돌아오면 여기에 서버 호출을 복구한다.
 */
export async function openSession(req: OpenSessionRequest): Promise<OpenSessionResult> {
  if (typeof req?.email !== 'string' || !EMAIL_SHAPE.test(req.email)) {
    return { ok: false, reason: 'rejected', error: '이메일 형식이 아님' }
  }
  if (!serverUrl()) {
    // mock 경로 — 기존 mock 서버로 전달
    try {
      const opened = await withTimeout(backend.openSession(req.email), 5_000)
      return { ok: true, sessionToken: opened.sessionToken }
    } catch (e) {
      return failure(e)
    }
  }
  // HTTP 경로 — 이메일은 P-07 complete 때 보낸다
  return { ok: true, sessionToken: 'local' }
}

// ── P-07 ─────────────────────────────────────────────────────

class NotSendableError extends Error {}

/**
 * 서버로 나가면 안 되는 필드 이름 — 어느 깊이에 있든 막는다
 * (buildReportPayload가 만드는 JSON을 지킨다 — 지금은 mock 서버로 가는 길에서만 부른다)
 * 2026-12-02 결정: 남긴 녹음은 JSON 필드가 아니라 multipart `audios` 파일로 나간다 (실제 서버 길 — sendReportHttp).
 *   받아쓰기(transcript) · 점수(cer · score) · 개별 사진 · 촬영 영상은 보내지 않는다
 */
const FORBIDDEN_KEYS = new Set([
  'wav',
  'transcript',
  'cer',
  'score',
  'photos',
  'captureVideo',
  'speech',
  'speechFeatures',
  'email',
])
/**
 * JSON 안에는 네컷 이미지(fourcut) 말고 파일 경로 · 원본 파일이 실려 나갈 일이 없다
 * 2026-12-02 결정: 남긴 녹음(최대 2개)과 키오스크가 만든 리포트 PDF는 multipart 파일로 보낸다 (sendReportHttp) — JSON 안에 파일 경로를 싣지는 않는다
 */
const RAW_FILE = /\.(wav|webm|mp4|jpe?g|png|pdf)$/i

/** 마지막 방어선 — 허용하지 않은 것이 섞여 있으면 보내지 않는다 */
function assertSendable(value: unknown, path = 'payload'): void {
  if (typeof value === 'string') {
    if (path !== 'payload.fourcut' && RAW_FILE.test(value.trim())) {
      throw new NotSendableError(`보낼 수 없는 값(파일 경로): ${path}`)
    }
    return
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => assertSendable(v, `${path}[${i}]`))
    return
  }
  if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(key)) throw new NotSendableError(`보낼 수 없는 필드: ${path}.${key}`)
      assertSendable(v, `${path}.${key}`)
    }
  }
}

/** 보내는 쪽 옵션 — root: 그 회차가 있는 저장 폴더 (다시 보내기가 예전 저장 폴더의 회차를 보낼 때. 기본은 지금 저장 폴더) */
export interface SendOptions {
  root?: string
}

/** 네컷 합성본(output/fourcut.png)만 읽어 JPEG로 바꾼다 — 렌더러가 준 경로는 쓰지 않는다 */
async function fourcutJpeg(sessionId: string, root?: string): Promise<Buffer> {
  assertSessionId(sessionId, 'fourcutJpeg')
  const path = root ? join(root, sessionId, 'output', 'fourcut.png') : composedPhotoPath(sessionId)
  await fileSize(path) // 없으면 여기서 던진다
  const image = nativeImage.createFromPath(path)
  if (image.isEmpty()) throw new Error('네컷 이미지를 읽을 수 없음')
  return image.toJPEG(90)
}

/** SPEC §6-2 — 허용한 필드만 하나씩 골라 담는다 (요청 객체를 통째로 펼치지 않는다) */
async function buildReportPayload(req: SendReportRequest, root?: string): Promise<ReportPayload> {
  const payload: ReportPayload = {
    sessionToken: req.sessionToken,
    sessionId: req.sessionId,
    kioskId: kioskId(),
    createdAt: req.createdAt,
    ageGroup: req.ageGroup,
    job: req.job,
    lines: req.lines.map(String),
    observations: req.observation.sounds.map((o) => ({
      sound: o.sound,
      ...(o.word ? { word: o.word } : {}),
      result: o.result,
    })),
    allSkipped: req.observation.allSkipped,
    positiveMessage: req.positiveMessage,
    fourcut: (await fourcutJpeg(req.sessionId, root)).toString('base64'),
  }
  assertSendable(payload)
  return payload
}

/** 서버로 보낼 녹음 하나 */
interface AudioToSend {
  /** 서버로 가는 이름 — line_1.wav · line_2.wav */
  name: string
  bytes: Buffer
}

/**
 * 이 회차의 "남긴 녹음"을 읽는다 — 회차 기록(result.json)에 적힌 파일만 (reportAudio.ts keptAudios).
 * 녹음 폴더를 훑지 않는다: 기록에 없는 파일(버린 녹음 · 지우기 실패분)은 폴더에 있어도 보내지 않는다.
 *   · 기록이 없거나 못 읽으면 녹음 없이 보낸다 (네컷 · 리포트는 그대로 나간다 — 녹음은 서버에서 선택 항목이다)
 *   · 녹음 하나를 못 읽으면(없음 · 잠김 · 깨짐) 그것만 빼고 나머지는 보낸다 (2026-12-02 사용자 확정)
 * @param root 그 회차가 있는 저장 폴더 — 다시 보내기가 예전 저장 폴더의 회차를 보낼 때도 그 폴더에서 읽는다
 */
async function readKeptAudios(sessionId: string, root: string): Promise<AudioToSend[]> {
  assertSessionId(sessionId, 'readKeptAudios')
  let record: unknown
  try {
    record = JSON.parse(await readFile(resultPathFor(sessionId, root), 'utf-8'))
  } catch (e) {
    console.warn(`[server] 회차 기록을 읽지 못해 녹음 없이 보낸다 — ${sessionId} · ${(e as NodeJS.ErrnoException).code ?? (e as Error).name}`)
    return []
  }
  const { version, sessionId: recorded } = (record ?? {}) as { version?: unknown; sessionId?: unknown }
  if (version !== 1 || recorded !== sessionId) {
    console.warn(`[server] 회차 기록이 이 회차의 것이 아니다 — 녹음 없이 보낸다 (${sessionId})`)
    return []
  }

  const audios: AudioToSend[] = []
  for (const kept of keptAudios(record)) {
    try {
      const bytes = await readFile(join(root, sessionId, 'audio', kept.file))
      if (!looksLikeWav(bytes)) throw new Error('WAV가 아니거나 비어 있다')
      audios.push({ name: kept.sendAs, bytes })
    } catch (e) {
      // ⚠️ 받아쓰기 · 이메일은 로그에 쓰지 않는다 — 파일 이름과 까닭만
      console.warn(
        `[server] 녹음을 읽지 못해 빼고 보낸다 — ${sessionId} · ${kept.sendAs}(${kept.file}) · ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`,
      )
    }
  }
  return audios
}

/**
 * HTTP multipart — photo + pdf + audios + data(email 포함). (서버 API 설명 — POST /api/v1/sessions/{sessionId}/complete)
 *   · photo  — 네컷 JPEG
 *   · pdf    — ⏳ 빈(0바이트) 자리 표시 (PR #5 그대로). 리포트 PDF 만들기는 아직 없다 (V2_BUILD_CHECKLIST 10단계)
 *   · audios — 남긴 녹음만 · 문장마다 1개 · 최대 2개 · 이름은 line_1.wav · line_2.wav (2026-12-03 — readKeptAudios).
 *              말하지 않은 문장 · 못 읽은 녹음은 뺀다. 하나도 없으면 audios 칸 자체를 싣지 않는다
 *   · data   — 아래 필드만. 리포트 문구(reportText)는 넣지 않는다 (2026-12-02 사용자 — 서버 필드 표에 없다 · 2026-12-03 뺌)
 *   확인 필요(백엔드 담당): ageGroup · sound · createdAt 값 표기가 서버 예시와 다르다 (V2_BUILD_CHECKLIST 9-4)
 */
async function sendReportHttp(req: SendReportRequest, url: string, root?: string): Promise<void> {
  const startedAt = Date.now()
  const form = new FormData()

  // photo
  form.append('photo', new Blob([await fourcutJpeg(req.sessionId, root)], { type: 'image/jpeg' }), 'photo.jpg')

  // pdf — 빈 자리 표시 (V2_BUILD_CHECKLIST 10단계)
  form.append('pdf', new Blob([], { type: 'application/pdf' }), 'report.pdf')

  // audios — 남긴 녹음만 (회차 기록에 적힌 것)
  const audios = await readKeptAudios(req.sessionId, root ?? getDataRoot())
  for (const audio of audios) {
    form.append('audios', new Blob([audio.bytes], { type: 'audio/wav' }), audio.name)
  }
  console.log(`[server] 보낼 녹음 ${audios.length}개${audios.length ? ` (${audios.map((a) => a.name).join(' · ')})` : ''}`)

  // data JSON — 허용한 필드만 하나씩 (요청 객체를 통째로 펼치지 않는다)
  const data = {
    email: req.email,
    ageGroup: req.ageGroup,
    job: req.job,
    createdAt: req.createdAt,
    lines: req.lines,
    observations: req.observation.sounds.map((o) => ({
      sound: o.sound,
      ...(o.word ? { word: o.word } : {}),
      result: o.result,
    })),
    allSkipped: req.observation.allSkipped,
    positiveMessage: req.positiveMessage,
  }
  form.append('data', JSON.stringify(data))

  const res = await fetch(`${url}/api/v1/sessions/${req.sessionId}/complete`, {
    method: 'POST',
    body: form,
    // 다른 주소로 넘기는 응답(3xx)은 따라가지 않고 실패로 본다 — 따라가면 녹음 · 이메일이 다른 곳으로 가거나,
    // 301 · 302는 본문 없는 GET으로 바뀌어 아무것도 안 갔는데 "보냄"으로 적힌다 (2026-12-03). 실패로 남으면 다시 보낸다
    redirect: 'error',
    // 시간이 넘으면 요청 자체를 끊는다 — 안 끊으면 "실패"로 적은 뒤에 서버에 닿아, 다시 보내기가 같은 리포트를 또 보낸다.
    // 한도는 이 함수를 부른 때부터 센다 (sendReport의 withTimeout과 같은 시각에 끝나게) — 네컷 · 녹음을 읽는 데 쓴 시간만큼
    // 요청이 더 살아 있으면, 실패로 적은 뒤에 서버가 받는 틈이 생긴다 (2026-12-03)
    signal: AbortSignal.timeout(Math.max(1, REPORT_SEND_TIMEOUT_MS - (Date.now() - startedAt))),
  })
  if (!res.ok) throw new Error(`서버 오류 ${res.status}`)
}

/**
 * 분석이 끝나면 바로 부른다. 인쇄와 나란히 돌고, 결과와 무관하게 인쇄는 그대로 간다.
 * 2026-12-02: 실패하면 회차 폴더의 result.json으로 retention.ts가 하루 간격으로 다시 보낸다 (SPEC §6-1 · §6-5).
 * 다시 보내기도 이 함수를 그대로 쓴다.
 */
export async function sendReport(req: SendReportRequest, options: SendOptions = {}): Promise<SendReportResult> {
  // 설치판인데 서버 주소가 없다(설정 파일이 없거나 지워짐) — 가짜 서버에 "보냄"으로 적으면 메일은 안 나갔는데 다시 보내지도 않는다.
  // 실패로 남겨 두면 설정 파일을 되살린 뒤 다시 보내기가 보낸다 (보관 일수 안에서)
  // 주소는 한 번만 읽는다 — 보내는 도중에 서버 스위치를 바꿔도 이 요청은 시작한 쪽으로 끝까지 간다 (2026-12-03)
  const url = serverUrl()
  const target: ServerTarget = app.isPackaged || url ? 'real' : 'mock'
  if (app.isPackaged && !url) {
    console.warn('[server] 서버 주소가 없다 (kiosk.config.json) — 전송하지 않고 실패로 남긴다')
    return { ok: false, reason: 'offline', error: '서버 주소 없음 (kiosk.config.json의 serverUrl)', target }
  }
  try {
    const work = url
      ? sendReportHttp(req, url, options.root)
      : buildReportPayload(req, options.root).then((payload) => backend.sendReport(payload))
    await withTimeout(work, REPORT_SEND_TIMEOUT_MS)
    return { ok: true, target }
  } catch (e) {
    const failed = failure(e)
    console.warn(`[server] 리포트 데이터 전송 실패 — ${failed.reason} · ${failed.error}`)
    return { ...failed, target }
  }
}

// ── M-03 ─────────────────────────────────────────────────────

/** 세션 닫기 — 서버 엔드포인트 없음. mock 경로에서만 in-memory 정리 */
export async function closeSession(sessionToken: string): Promise<void> {
  if (!serverUrl()) {
    try { await backend.closeSession(sessionToken) } catch { /* 무시 */ }
  }
}
