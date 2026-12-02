/**
 * src/main/server.ts — 백엔드 서버와 주고받기 (B모드에서만 쓴다 — A모드는 인터넷을 쓰지 않는다)
 *
 * P-02a  이메일 확인 후 로컬 저장 (서버 호출 없음 — 카카오 로그인 돌아오면 여기에 복구)
 * P-07   complete 한 번으로 photo + data(email 포함) 전송
 * M-03   closeSession — 서버 엔드포인트 없음 · no-op
 *
 * MDV_SERVER_URL 환경변수가 있으면 HTTP, 없으면 mock.
 */

import { nativeImage } from 'electron'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { REPORT_SEND_TIMEOUT_MS } from '../shared/constants'
import { kioskId, serverUrl } from './config'
import { MockNetworkError, mockBackend } from './mock/server'
import { composedPhotoPath, fileSize, pathsFor } from './storage'
import type {
  OpenSessionRequest,
  OpenSessionResult,
  ReportPayload,
  SendReportRequest,
  SendReportResult,
  ServerFailReason,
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
    err instanceof TimeoutError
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

/** 서버로 나가면 안 되는 필드 이름 — 어느 깊이에 있든 막는다 */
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
/** 네컷 이미지(fourcut) 말고는 파일 경로 · 원본 파일이 실려 나갈 일이 없다 */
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

/** 네컷 합성본(output/fourcut.png)만 읽어 JPEG로 바꾼다 — 렌더러가 준 경로는 쓰지 않는다 */
async function fourcutJpegBase64(sessionId: string): Promise<string> {
  const path = composedPhotoPath(sessionId)
  await fileSize(path) // 없으면 여기서 던진다
  const image = nativeImage.createFromPath(path)
  if (image.isEmpty()) throw new Error('네컷 이미지를 읽을 수 없음')
  return image.toJPEG(90).toString('base64')
}

/** SPEC §6-2 — 허용한 필드만 하나씩 골라 담는다 (요청 객체를 통째로 펼치지 않는다) */
async function buildReportPayload(req: SendReportRequest): Promise<ReportPayload> {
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
    reportText: req.reportText,
    fourcut: await fourcutJpegBase64(req.sessionId),
  }
  assertSendable(payload)
  return payload
}

/** HTTP multipart — photo + WAV + data(email 포함) */
async function sendReportHttp(req: SendReportRequest): Promise<void> {
  const form = new FormData()

  // photo
  const photoPath = composedPhotoPath(req.sessionId)
  await fileSize(photoPath)
  const photoImg = nativeImage.createFromPath(photoPath)
  if (photoImg.isEmpty()) throw new Error('네컷 이미지를 읽을 수 없음')
  form.append('photo', new Blob([photoImg.toJPEG(90)], { type: 'image/jpeg' }), 'photo.jpg')

  // pdf — mock
  form.append('pdf', new Blob([], { type: 'application/pdf' }), 'report.pdf')

  // audios
  const audioDir = pathsFor(req.sessionId).audioDir
  const wavFiles = (await readdir(audioDir).catch(() => [])).filter((f) => f.endsWith('.wav'))
  for (const f of wavFiles) {
    const bytes = await readFile(join(audioDir, f))
    form.append('audios', new Blob([bytes], { type: 'audio/wav' }), f)
  }

  // data JSON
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
    reportText: req.reportText,
    positiveMessage: req.positiveMessage,
  }
  form.append('data', JSON.stringify(data))

  const res = await fetch(`${serverUrl()!}/api/v1/sessions/${req.sessionId}/complete`, {
    method: 'POST',
    body: form,
  })
  if (!res.ok) throw new Error(`서버 오류 ${res.status}`)
}

/**
 * 분석이 끝나면 바로 부른다. 인쇄와 나란히 돌고, 결과와 무관하게 인쇄는 그대로 간다.
 * 실패해도 다시 보내려고 데이터를 남기지 않는다 — 그 뒤 처리는 서버 몫 (SPEC §6-1 · §6-5).
 */
export async function sendReport(req: SendReportRequest): Promise<SendReportResult> {
  try {
    const work = serverUrl()
      ? sendReportHttp(req)
      : buildReportPayload(req).then((payload) => backend.sendReport(payload))
    await withTimeout(work, REPORT_SEND_TIMEOUT_MS)
    return { ok: true }
  } catch (e) {
    const failed = failure(e)
    console.warn(`[server] 리포트 데이터 전송 실패 — ${failed.reason} · ${failed.error}`)
    return failed
  }
}

// ── M-03 ─────────────────────────────────────────────────────

/** 세션 닫기 — 서버 엔드포인트 없음. mock 경로에서만 in-memory 정리 */
export async function closeSession(sessionToken: string): Promise<void> {
  if (!serverUrl()) {
    try { await backend.closeSession(sessionToken) } catch { /* 무시 */ }
  }
}
