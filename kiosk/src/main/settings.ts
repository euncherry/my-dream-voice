/**
 * src/main/settings.ts — 관리자 화면(D-02)에서 바꾸는 설정 (2026-12-02)
 *
 * <userData>/settings.json — 설치 폴더(Program Files)는 앱이 쓸 수 없어서, 기계 이름 · 서버 주소 같은
 * 고정값은 kiosk.config.json에, 직원이 화면에서 바꾸는 값은 여기에 둔다.
 *
 *   retentionDays  B 회차(목소리 원본 · 분석 결과 · 이메일 · 네컷)를 기기에 두는 일수 — 기본 3 (SPEC §10-2)
 *   dataDir        회차 폴더를 두는 곳 — 바꾸면 다시 시작할 때 적용 (없으면 기본 위치)
 *   pastDataDirs   예전 저장 폴더 — 남은 회차를 보관 일수에 맞춰 지우러 계속 들른다 (다 비면 목록에서 뺀다)
 *
 * ⚠️ 손님 데이터는 여기에 넣지 않는다.
 */

import { app } from 'electron'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export const RETENTION_DAYS_DEFAULT = 3
export const RETENTION_DAYS_MIN = 1
export const RETENTION_DAYS_MAX = 30

export interface KioskSettings {
  retentionDays: number
  dataDir?: string
  pastDataDirs: string[]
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

function sanitize(raw: Partial<KioskSettings>): KioskSettings {
  const dataDir = typeof raw.dataDir === 'string' && raw.dataDir.trim() ? raw.dataDir.trim() : undefined
  const past = Array.isArray(raw.pastDataDirs)
    ? [...new Set(raw.pastDataDirs.filter((d): d is string => typeof d === 'string' && d.trim() !== ''))]
    : []
  return {
    retentionDays: clampRetentionDays(raw.retentionDays ?? RETENTION_DAYS_DEFAULT),
    ...(dataDir ? { dataDir } : {}),
    pastDataDirs: past,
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

/** 바꾼 값만 넘긴다 — 임시 파일에 쓰고 바꿔 끼워 반쯤 쓴 파일이 남지 않게 */
export async function saveSettings(patch: Partial<KioskSettings>): Promise<KioskSettings> {
  current = sanitize({ ...current, ...patch })
  const path = settingsPath()
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.tmp`
  await writeFile(tmp, JSON.stringify(current, null, 2), 'utf-8')
  await rename(tmp, path)
  return current
}
