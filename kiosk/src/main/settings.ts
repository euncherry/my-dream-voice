/**
 * src/main/settings.ts — 관리자 화면(D-02)에서 바꾸는 설정 (2026-12-02)
 *
 * <userData>/settings.json — 설치 폴더(Program Files)는 앱이 쓸 수 없어서, 기계 이름 · 서버 주소 같은
 * 고정값은 kiosk.config.json에, 직원이 화면에서 바꾸는 값은 여기에 둔다.
 *
 *   retentionDays  B 회차(목소리 원본 · 분석 결과 · 이메일 · 네컷)를 기기에 두는 일수 — 기본 3 (SPEC §10-2)
 *   dataDir        회차 폴더를 두는 곳 — 바꾸면 다시 시작할 때 적용 (없으면 기본 위치)
 *   pastDataDirs   예전 저장 폴더 — 남은 회차를 보관 일수에 맞춰 지우러 계속 들른다 (다 비면 목록에서 뺀다)
 *   paperLeft      남은 용지 장수 (0~400 · 2026-12-03) — 직원이 한 번도 맞추지 않았으면 없다("모름") · 인쇄할 때마다 print.ts가 1장씩 뺀다
 *
 * ⚠️ 손님 데이터는 여기에 넣지 않는다.
 */

import { app } from 'electron'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { PAPER_ROLL_SHEETS } from '../shared/constants'

export const RETENTION_DAYS_DEFAULT = 3
export const RETENTION_DAYS_MIN = 1
export const RETENTION_DAYS_MAX = 30

export interface KioskSettings {
  retentionDays: number
  dataDir?: string
  pastDataDirs: string[]
  paperLeft?: number
}

let current: KioskSettings = { retentionDays: RETENTION_DAYS_DEFAULT, pastDataDirs: [] }

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

export function clampRetentionDays(value: unknown): number {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return RETENTION_DAYS_DEFAULT
  return Math.min(RETENTION_DAYS_MAX, Math.max(RETENTION_DAYS_MIN, n))
}

function clampPaperLeft(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return Math.min(PAPER_ROLL_SHEETS, Math.max(0, Math.round(value)))
}

function sanitize(raw: Partial<KioskSettings>): KioskSettings {
  const dataDir = typeof raw.dataDir === 'string' && raw.dataDir.trim() ? raw.dataDir.trim() : undefined
  const past = Array.isArray(raw.pastDataDirs)
    ? [...new Set(raw.pastDataDirs.filter((d): d is string => typeof d === 'string' && d.trim() !== ''))]
    : []
  const paperLeft = clampPaperLeft(raw.paperLeft)
  return {
    retentionDays: clampRetentionDays(raw.retentionDays ?? RETENTION_DAYS_DEFAULT),
    ...(dataDir ? { dataDir } : {}),
    pastDataDirs: past,
    ...(paperLeft !== undefined ? { paperLeft } : {}),
  }
}

/** 앱 시작 때 한 번 — 없거나 깨졌으면 기본값 */
export async function loadSettings(): Promise<KioskSettings> {
  try {
    current = sanitize(JSON.parse(await readFile(settingsPath(), 'utf-8')) as Partial<KioskSettings>)
  } catch {
    current = sanitize({})
  }
  return current
}

export function getSettings(): KioskSettings {
  return current
}

/** 앞의 저장이 끝난 뒤에 쓴다 — 인쇄 장수 빼기와 관리자 저장이 겹쳐도 같은 임시 파일을 두고 다투지 않게 (2026-12-03) */
let writing: Promise<void> = Promise.resolve()

async function writeCurrent(): Promise<void> {
  const path = settingsPath()
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.tmp`
  await writeFile(tmp, JSON.stringify(current, null, 2), 'utf-8')
  await rename(tmp, path)
}

/** 바꾼 값만 넘긴다 — 임시 파일에 쓰고 바꿔 끼워 반쯤 쓴 파일이 남지 않게 */
export async function saveSettings(patch: Partial<KioskSettings>): Promise<KioskSettings> {
  current = sanitize({ ...current, ...patch })
  const mine = writing.then(writeCurrent)
  writing = mine.catch(() => undefined) // 한 번 실패해도 다음 저장은 한다
  await mine
  return current
}

/** 인쇄 1장 — 맞춰 둔 장수가 없으면("모름") 세지 않는다. 0장이어도 인쇄는 막지 않는다 */
export async function takePaperSheet(): Promise<void> {
  const { paperLeft } = current
  if (paperLeft === undefined || paperLeft <= 0) return
  await saveSettings({ paperLeft: paperLeft - 1 })
}
