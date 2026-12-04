/**
 * src/main/retention.ts — B모드 기기 보관 · 자동 삭제 · 다시 보내기 (2026-12-02 사용자 결정)
 *
 * 근거: SPEC §6-1 · §6-5 · §10-2 · PAGE_SPEC M-03 · D-02
 *
 *   보관     P-07 분석이 끝나면 회차 폴더에 result.json (나이 · 직업 · 문장 · 받아쓰기 · 인식률 · 관찰 결과 · 이메일 · 전송 상태 — 리포트 PDF는 남기지 않고 다시 보낼 때 다시 만든다).
 *            M-03에서 개별 사진 · 촬영 영상 · PDF를 지우고(storage.finishSession), 목소리 원본 · 네컷 · result.json은 남긴다.
 *   자동 삭제 보관 일수(기본 3 · settings.json)가 지난 회차는 폴더째 지운다 — 성공한 회차도.
 *            보관 일수는 **남길 때의 값**을 result.json에 적어 둔다 — 나중에 일수를 올려도 이미 남긴 회차는 길어지지 않는다
 *            (그 보호자가 동의한 기간보다 오래 두지 않는다. 내리면 바로 짧아진다).
 *            result.json이 없는 손님 회차(끝까지 못 간 것)는 설치판에서 바로 지운다 (개발 실행은 점검용으로 남긴다).
 *            남긴 회차에 개별 사진 · 영상이 남아 있으면(P-07 직후 앱이 꺼져 M-03 정리를 못 한 경우) 그것도 지운다.
 *   다시 보내기 전송이 실패한 회차를 다시 보낸다 — 앱을 켜고 2분 뒤(네트워크가 잡힌 뒤) · 하루 간격 ·
 *            관리자 [지금 다시 보내기]. (다른 회차 전송이 성공했을 때 같이 보내는 것은 뺐다 — 2026-12-02 사용자 결정)
 *            개발 실행은 **지금 서버(가짜/진짜)의 것만** 다시 보낸다 (2026-12-03 — send.target). 안 가리면 가짜로 시험하다 남은
 *            회차가 스위치를 켜는 순간 실제 메일로 나가고, 진짜로 못 보낸 회차를 가짜 서버가 "보냄"으로 적는다. 설치판은 전부 보낸다.
 *
 * 언제 도나: 앱을 켤 때(정리) · 2분 뒤(다시 보내기) · 새 손님(정리) · 1시간 간격(정리 — 2026-12-03 · 동의 문구의 "최대 ○일"보다
 *            하루 가까이 늦게 지워지지 않게) · 하루 간격(다시 보내기).
 * 살펴보는 폴더: 지금 저장 폴더 + 기본 위치 + 관리자가 고른 폴더 + 예전 저장 폴더 — 고른 디스크가 빠져 기본 위치로
 *            돌아가 저장한 날의 회차도 놓치지 않게, 앱이 쓸 수 있는 폴더를 늘 다 본다.
 * 진행 중인 회차(storage.getActiveSessionId)는 건드리지 않는다.
 *
 * ⚠️ 보관 항목 · 기간은 P-02 필수 동의와 SPEC §10에 적힌 그대로다 — 바꾸려면 동의 문구를 같이 바꾼다 (CLAUDE.md 금지사항 4).
 * ⚠️ 이메일 · 받아쓰기는 로그에 쓰지 않는다.
 */

import { app } from 'electron'
import { readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, parse, resolve } from 'node:path'
import { serverTarget } from './config'
import { sendReport } from './server'
import { getSettings, saveSettings } from './settings'
import {
  assertSessionId,
  defaultDataRoot,
  getActiveSessionId,
  getDataRoot,
  parseGuestDir,
  removeSessionDir,
  resultPathFor,
  stripTransient,
} from './storage'
import type {
  AdminResendSummary,
  RetainedItem,
  SaveResultRequest,
  SendReportRequest,
  SendReportResult,
  SessionResultRecord,
} from '../shared/types'

const DAY_MS = 24 * 60 * 60 * 1000
/** 다시 보내기 간격 (SPEC §6-1 — 2026-12-02 "다시 보내기 하루 간격") */
export const RESEND_INTERVAL_MS = DAY_MS
/** 정리(자동 삭제) 간격 — 2026-12-03 사용자 확정 (예전: 다시 보내기와 같이 하루 간격 — 보관 일수보다 하루 가까이 늦게 지워질 수 있었다) */
export const CLEANUP_INTERVAL_MS = 60 * 60_000
/** 앱을 켠 뒤 첫 다시 보내기까지 — 켜자마자는 Wi-Fi · DHCP가 안 잡혀 있어 전부 실패하기 쉽다 */
const STARTUP_RESEND_DELAY_MS = 2 * 60_000

const log = (line: string): void => console.log(`[retention] ${line}`)
const warn = (line: string): void => console.warn(`[retention] ${line}`)
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** 폴더 경로를 견줄 때 — Windows는 대소문자를 가리지 않는다 */
export function pathKey(path: string): string {
  const full = resolve(path)
  return process.platform === 'win32' ? full.toLowerCase() : full
}

// ── result.json 읽고 쓰기 ────────────────────────────────────

type ResultState = 'ok' | 'absent' | 'unreadable'

/** absent: 파일이 없다(끝까지 못 간 회차) · unreadable: 있는데 못 읽는다(깨짐 · 잠김 · 다른 버전) — 둘을 가른다 */
async function readRecord(
  root: string,
  sessionId: string,
): Promise<{ record: SessionResultRecord | null; state: ResultState }> {
  let raw: string
  try {
    raw = await readFile(resultPathFor(sessionId, root), 'utf-8')
  } catch (e) {
    return { record: null, state: (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'absent' : 'unreadable' }
  }
  try {
    const record = JSON.parse(raw) as SessionResultRecord
    if (record?.version === 1 && record.sessionId === sessionId) return { record, state: 'ok' }
  } catch {
    /* 아래로 */
  }
  return { record: null, state: 'unreadable' }
}

/**
 * 임시 파일에 쓰고 바꿔 끼운다 — 쓰다 꺼져도 반쯤 쓴 result.json이 남지 않게.
 * Windows에서는 다른 쪽이 그 파일을 읽는 순간(정리 · 관리자 목록 · 백신) 바꿔 끼우기가 EPERM으로 실패한다 — 몇 번 다시 한다.
 */
async function writeRecord(record: SessionResultRecord, root: string): Promise<void> {
  const path = resultPathFor(record.sessionId, root)
  const tmp = `${path}.tmp`
  await writeFile(tmp, JSON.stringify(record, null, 2), 'utf-8')
  let lastError: unknown
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      await rename(tmp, path)
      return
    } catch (e) {
      lastError = e
      const code = (e as NodeJS.ErrnoException).code
      if (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') break
      await sleep(40 * (attempt + 1))
    }
  }
  await rm(tmp, { force: true }).catch(() => undefined)
  throw lastError
}

/** 회차마다 result.json 읽고-고쳐-쓰기를 한 줄로 세운다 (전송 결과 기록이 겹치지 않게) */
const queues = new Map<string, Promise<unknown>>()

function inOrder<T>(sessionId: string, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(sessionId) ?? Promise.resolve()).then(work, work)
  const tail = next.catch(() => undefined)
  queues.set(sessionId, tail)
  void tail.then(() => {
    if (queues.get(sessionId) === tail) queues.delete(sessionId)
  })
  return next
}

/** P-07 — 분석이 끝나면(성공 · 실패 모두) 남긴다. 녹음은 파일 이름만 적는다 */
export async function saveResult(req: SaveResultRequest): Promise<void> {
  assertSessionId(req.sessionId, 'saveResult')
  const email = typeof req.email === 'string' && req.email.trim() ? req.email.trim() : undefined
  const canSend = req.analysis === 'done' && Boolean(req.observation) && Boolean(email)
  const record: SessionResultRecord = {
    version: 1,
    sessionId: req.sessionId,
    savedAt: new Date().toISOString(),
    // 이 보호자가 동의한 보관 일수 — 나중에 설정을 올려도 이 회차는 이 일수를 넘기지 않는다 (expiresAtOf)
    retentionDays: getSettings().retentionDays,
    createdAt: req.createdAt,
    ageGroup: req.ageGroup,
    job: req.job,
    lines: req.lines.map(String),
    speech: (req.speech ?? []).flatMap((line) =>
      line.parts.map((part) => ({
        line: line.line,
        text: part.text,
        ...(part.transcript !== undefined ? { transcript: part.transcript } : {}),
        ...(part.cer !== undefined ? { cer: part.cer } : {}),
        retried: Boolean(part.retried),
        ...(part.wav ? { wav: basename(part.wav) } : {}),
      })),
    ),
    analysis: req.analysis,
    ...(req.observation ? { observation: req.observation } : {}),
    ...(typeof req.durationSeconds === 'number' ? { durationSeconds: req.durationSeconds } : {}),
    ...(email ? { email } : {}),
    send: { status: canSend ? 'pending' : 'none', attempts: 0, target: app.isPackaged ? 'real' : serverTarget() },
  }
  await inOrder(req.sessionId, () => writeRecord(record, getDataRoot()))
  log(`분석 결과 남김 — ${req.sessionId} (${record.send.status})`)
}

/** P-07 · 다시 보내기 — 전송을 한 번 할 때마다 결과를 적는다 (result.json이 없으면 아무것도 안 한다) */
export function recordSendAttempt(
  sessionId: string,
  result: SendReportResult,
  root = getDataRoot(),
): Promise<void> {
  return inOrder(sessionId, async () => {
    const { record } = await readRecord(root, sessionId)
    if (!record || record.send.status === 'none') return
    const now = new Date().toISOString()
    const target = result.target ?? record.send.target
    record.send = {
      status: result.ok ? 'sent' : 'failed',
      attempts: record.send.attempts + 1,
      lastAttemptAt: now,
      ...(result.ok ? { sentAt: now } : { lastReason: result.reason }),
      ...(target ? { target } : {}),
    }
    try {
      await writeRecord(record, root)
    } catch (e) {
      warn(`전송 결과 기록 실패 — ${sessionId} · ${(e as Error).message}`)
    }
  })
}

// ── 둘러보기 ─────────────────────────────────────────────────

interface FoundSession {
  root: string
  sessionId: string
  startedAt: Date
  record: SessionResultRecord | null
  resultState: ResultState
  /** 지금 저장 폴더가 아닌 곳에 있다 */
  inPastFolder: boolean
}

/**
 * 살펴볼 폴더 — 지금 저장 폴더 + 앱이 쓸 수 있는 나머지(기본 위치 · 고른 폴더 · 예전 폴더).
 * pastDataDirs 기록에만 기대지 않는다: 고른 디스크가 빠진 날 기본 위치에 저장된 회차를 놓치면 영영 안 지워진다.
 */
function roots(): { root: string; past: boolean }[] {
  const current = resolve(getDataRoot())
  const { dataDir, pastDataDirs } = getSettings()
  const seen = new Set([pathKey(current)])
  const others: string[] = []
  for (const dir of [defaultDataRoot(), ...(dataDir ? [dataDir] : []), ...pastDataDirs]) {
    const key = pathKey(dir)
    if (seen.has(key)) continue
    seen.add(key)
    others.push(resolve(dir))
  }
  return [{ root: current, past: false }, ...others.map((root) => ({ root, past: true }))]
}

async function scan(): Promise<FoundSession[]> {
  const found: FoundSession[] = []
  for (const { root, past } of roots()) {
    let names: string[]
    try {
      names = (await readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name)
    } catch {
      continue // 폴더가 없거나 디스크가 빠짐
    }
    for (const sessionId of names) {
      const guest = parseGuestDir(sessionId)
      if (!guest) continue
      if (sessionId === getActiveSessionId()) continue // 어느 폴더에 있든 진행 중인 회차는 건드리지 않는다
      const { record, state } = await readRecord(root, sessionId)
      found.push({ root, sessionId, startedAt: guest.startedAt, record, resultState: state, inPastFolder: past })
    }
  }
  return found
}

function savedAtOf(s: FoundSession): number {
  const t = s.record ? Date.parse(s.record.savedAt) : NaN
  return Number.isFinite(t) ? t : s.startedAt.getTime()
}

/** 남길 때의 일수와 지금 설정 가운데 짧은 쪽 — 설정을 올려도 이미 남긴 회차는 길어지지 않는다 */
function expiresAtOf(s: FoundSession): number {
  const now = getSettings().retentionDays
  const atSave = s.record?.retentionDays
  const days = typeof atSave === 'number' && atSave > 0 ? Math.min(atSave, now) : now
  return savedAtOf(s) + days * DAY_MS
}

/** 관리자 목록용 — 아이디는 첫 글자만 (두 글자 이하면 전부 가린다) */
function maskEmail(email?: string): string | undefined {
  if (!email) return undefined
  const at = email.lastIndexOf('@')
  if (at < 1) return '***'
  const local = email.slice(0, at)
  return `${local.length <= 2 ? '' : local.slice(0, 1)}***${email.slice(at)}`
}

/** D-02 보관 목록 — 관찰 결과 · 받아쓰기는 넣지 않는다 */
export async function listRetained(): Promise<RetainedItem[]> {
  const items: RetainedItem[] = []
  for (const s of await scan()) {
    if (!s.record) continue
    const r = s.record
    items.push({
      sessionId: s.sessionId,
      savedAt: r.savedAt,
      expiresAt: new Date(expiresAtOf(s)).toISOString(),
      ageGroup: r.ageGroup,
      job: r.job,
      analysis: r.analysis,
      send: r.send.status,
      attempts: r.send.attempts,
      ...(r.send.lastAttemptAt ? { lastAttemptAt: r.send.lastAttemptAt } : {}),
      ...(r.email ? { emailMasked: maskEmail(r.email) } : {}),
      inPastFolder: s.inPastFolder,
    })
  }
  return items.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
}

// ── 자동 삭제 ────────────────────────────────────────────────

/**
 * 보관 일수가 지난 회차 · 끝까지 못 간 회차(설치판)를 지우고, 남기는 회차에 남아 있는 개별 사진 · 영상을 지운다.
 * 실패해도 앱 · 다음 손님을 막지 않는다.
 * @returns 지운 회차 수
 */
export async function runCleanup(): Promise<number> {
  let removed = 0
  const now = Date.now()
  try {
    for (const s of await scan()) {
      // 읽을 수 없는 result.json(깨짐 · 다른 버전)은 "없음"으로 보지 않는다 — 폴더 이름의 시각으로 보관 일수를 센다
      const expired = s.resultState !== 'absent' && expiresAtOf(s) <= now
      // result.json 없는 손님 회차 = 도중에 꺼졌거나 정리가 실패한 것. 개발 실행은 점검용으로 남긴다 (예전 규칙 그대로)
      const leftover = s.resultState === 'absent' && app.isPackaged
      if (s.sessionId === getActiveSessionId()) continue // 둘러본 뒤에 시작된 회차일 수 있다
      if (!expired && !leftover) {
        // 남기는 회차 — 개별 사진 · 영상 · PDF가 남아 있으면 지운다 (M-03 정리를 못 한 경우)
        if (s.resultState !== 'absent') await stripTransient(s.root, s.sessionId)
        continue
      }
      try {
        await removeSessionDir(s.root, s.sessionId)
        removed++
        log(`${expired ? '보관 일수 지남' : '끝까지 못 간 회차'} — 삭제 ${s.sessionId}`)
      } catch (e) {
        warn(`삭제 실패 ${s.sessionId} — ${(e as Error).message}`)
      }
    }
    await forgetEmptyPastRoots()
  } catch (e) {
    warn(`정리 실패 — ${(e as Error).message}`)
  }
  return removed
}

/**
 * 예전 저장 폴더에 손님 회차가 더 없으면 목록에서 뺀다.
 * **확실할 때만** 뺀다 — 폴더를 읽었는데 손님 회차가 없거나, 폴더는 없는데 그 드라이브는 읽히는 경우.
 * 드라이브가 잠깐 안 잡힌 것(같은 ENOENT)을 "비었다"로 보면, 디스크가 돌아왔을 때 그 안의 회차를 영영 안 지운다.
 */
async function forgetEmptyPastRoots(): Promise<void> {
  const { pastDataDirs } = getSettings()
  if (pastDataDirs.length === 0) return
  const keep: string[] = []
  for (const dir of pastDataDirs) {
    try {
      const names = await readdir(dir)
      if (names.some((n) => parseGuestDir(n))) keep.push(dir)
    } catch (e) {
      const gone = (e as NodeJS.ErrnoException).code === 'ENOENT'
      const driveReadable = await stat(parse(resolve(dir)).root).then(
        () => true,
        () => false,
      )
      if (!(gone && driveReadable)) keep.push(dir)
    }
  }
  if (keep.length !== pastDataDirs.length) await saveSettings({ pastDataDirs: keep })
}

/** D-02 [지금 모두 지우기] — 보관 회차 전부 (진행 중인 회차는 빼고) */
export async function deleteAllRetained(): Promise<number> {
  let removed = 0
  for (const s of await scan()) {
    if (s.sessionId === getActiveSessionId()) continue
    try {
      await removeSessionDir(s.root, s.sessionId)
      removed++
    } catch (e) {
      warn(`삭제 실패 ${s.sessionId} — ${(e as Error).message}`)
    }
  }
  await forgetEmptyPastRoots()
  log(`관리자 — 보관 회차 ${removed}개 삭제`)
  return removed
}

// ── 다시 보내기 ──────────────────────────────────────────────

function requestFrom(record: SessionResultRecord): SendReportRequest | null {
  if (!record.email || !record.observation) return null
  return {
    sessionId: record.sessionId,
    sessionToken: record.sessionId,
    email: record.email,
    createdAt: record.createdAt,
    ageGroup: record.ageGroup,
    job: record.job,
    lines: record.lines,
    observation: record.observation,
    // 예전 기록에는 없다 — 남긴 시각이 처음 보낸 때와 같다
    durationSeconds:
      record.durationSeconds ?? Math.round((Date.parse(record.savedAt) - Date.parse(record.createdAt)) / 1000),
  }
}

let resending: Promise<AdminResendSummary> | null = null

/**
 * 못 보낸 회차를 다시 보낸다 — 예전 저장 폴더에 남은 것도 (네컷을 그 폴더에서 읽는다). 하나씩 차례로.
 * 이미 도는 중이면 그 결과를 같이 기다린다.
 */
export function resendPending(): Promise<AdminResendSummary> {
  if (resending) return resending
  resending = (async () => {
    const summary: AdminResendSummary = { tried: 0, sent: 0, failed: 0 }
    const now = Date.now()
    for (const s of await scan()) {
      if (!s.record) continue
      if (s.record.send.status !== 'pending' && s.record.send.status !== 'failed') continue
      if (expiresAtOf(s) <= now) continue // 곧 지울 것
      const request = requestFrom(s.record)
      if (!request) continue
      // 개발 실행 — 지금 서버의 것만 (스위치는 도는 중에도 바뀔 수 있어 하나마다 본다). 적힌 서버가 없는 예전 기록도 건너뛴다
      if (!app.isPackaged && s.record.send.target !== serverTarget()) {
        summary.otherServer = (summary.otherServer ?? 0) + 1
        continue
      }
      summary.tried++
      const result = await sendReport(request, { root: s.root })
      await recordSendAttempt(s.sessionId, result, s.root)
      if (result.ok) summary.sent++
      else summary.failed++
    }
    if (summary.tried > 0) log(`다시 보내기 — ${summary.tried}개 중 ${summary.sent}개 보냄 · ${summary.failed}개 실패`)
    if (summary.otherServer) log(`다시 보내기 — ${summary.otherServer}개는 지금 서버의 것이 아니라 건너뜀 (개발 실행)`)
    return summary
  })().finally(() => {
    resending = null
  })
  return resending
}

// ── 앱 시작 · 1시간 간격(정리) · 하루 간격(다시 보내기) ──────────────────────────────────────

let cleanupTimer: NodeJS.Timeout | null = null
let resendTimer: NodeJS.Timeout | null = null
let startupResend: NodeJS.Timeout | null = null
let nextCleanupAt: number | null = null
let nextResendAt: number | null = null

const isoOf = (at: number | null): string | undefined => (at ? new Date(at).toISOString() : undefined)

/** D-02 — 다음 자동 지우기 · 다음 자동 다시 보내기 */
export function getNextJobs(): { nextCleanupAt?: string; nextResendAt?: string } {
  const cleanup = isoOf(nextCleanupAt)
  const resend = isoOf(nextResendAt)
  return { ...(cleanup ? { nextCleanupAt: cleanup } : {}), ...(resend ? { nextResendAt: resend } : {}) }
}

/** 앱 시작 때 한 번 — 정리는 바로 · 그 뒤 1시간 간격, 다시 보내기는 2분 뒤 · 그 뒤 하루 간격. 창 뜨는 것을 기다리게 하지 않는다 */
export function startRetentionJobs(): void {
  if (cleanupTimer) return
  log('정리 (앱 시작)')
  void runCleanup()
  startupResend = setTimeout(() => {
    log('다시 보내기 (앱 시작 2분 뒤)')
    void resendPending().catch((e: unknown) => warn(`다시 보내기 실패 — ${(e as Error).message}`))
  }, STARTUP_RESEND_DELAY_MS)
  startupResend.unref()

  nextCleanupAt = Date.now() + CLEANUP_INTERVAL_MS
  cleanupTimer = setInterval(() => {
    nextCleanupAt = Date.now() + CLEANUP_INTERVAL_MS
    void runCleanup() // 지운 것이 있을 때만 로그가 남는다
  }, CLEANUP_INTERVAL_MS)
  cleanupTimer.unref()

  nextResendAt = Date.now() + RESEND_INTERVAL_MS
  resendTimer = setInterval(() => {
    nextResendAt = Date.now() + RESEND_INTERVAL_MS
    // 정리는 1시간 간격이 따로 한다 · 보관 일수가 지난 회차는 다시 보내기가 알아서 건너뛴다
    log('다시 보내기 (하루 간격)')
    void resendPending().catch((e: unknown) => warn(`다시 보내기 실패 — ${(e as Error).message}`))
  }, RESEND_INTERVAL_MS)
  resendTimer.unref()
}

export function stopRetentionJobs(): void {
  if (cleanupTimer) clearInterval(cleanupTimer)
  if (resendTimer) clearInterval(resendTimer)
  if (startupResend) clearTimeout(startupResend)
  cleanupTimer = null
  resendTimer = null
  startupResend = null
  nextCleanupAt = null
  nextResendAt = null
}
