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
 *   dailyPrintLimit  하루에 실제로 인쇄할 손님 네컷 수 (0~400 · 기본 100 · 2026-12-08) — 닿으면 P-01의 A를 막고 B는 사진을 메일로만
 *   printDay · printedToday  오늘(키오스크 PC 날짜 YYYY-MM-DD) 인쇄한 손님 네컷 수 — 날짜가 바뀌면 0부터
 *
 * ⚠️ 손님 데이터는 여기에 넣지 않는다.
 */

import { app } from 'electron'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { DAILY_PRINT_LIMIT_DEFAULT, PAPER_ROLL_SHEETS } from '../shared/constants'
import type { DailyPrintStatus } from '../shared/types'

export const RETENTION_DAYS_DEFAULT = 3
export const RETENTION_DAYS_MIN = 1
export const RETENTION_DAYS_MAX = 30

export interface KioskSettings {
  retentionDays: number
  dataDir?: string
  pastDataDirs: string[]
  paperLeft?: number
  dailyPrintLimit: number
  printDay?: string
  printedToday: number
}

let current: KioskSettings = {
  retentionDays: RETENTION_DAYS_DEFAULT,
  pastDataDirs: [],
  dailyPrintLimit: DAILY_PRINT_LIMIT_DEFAULT,
  printedToday: 0,
}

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

export function clampDailyPrintLimit(value: unknown): number {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return DAILY_PRINT_LIMIT_DEFAULT
  return Math.min(PAPER_ROLL_SHEETS, Math.max(0, n))
}

/** 키오스크 PC 날짜 (자정 기준 · 2026-12-08) */
export function localDay(at: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
}

function sanitize(raw: Partial<KioskSettings>): KioskSettings {
  const dataDir = typeof raw.dataDir === 'string' && raw.dataDir.trim() ? raw.dataDir.trim() : undefined
  const past = Array.isArray(raw.pastDataDirs)
    ? [...new Set(raw.pastDataDirs.filter((d): d is string => typeof d === 'string' && d.trim() !== ''))]
    : []
  const paperLeft = clampPaperLeft(raw.paperLeft)
  const printDay = typeof raw.printDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.printDay) ? raw.printDay : undefined
  const printed = Math.round(Number(raw.printedToday))
  return {
    retentionDays: clampRetentionDays(raw.retentionDays ?? RETENTION_DAYS_DEFAULT),
    ...(dataDir ? { dataDir } : {}),
    pastDataDirs: past,
    ...(paperLeft !== undefined ? { paperLeft } : {}),
    dailyPrintLimit: clampDailyPrintLimit(raw.dailyPrintLimit ?? DAILY_PRINT_LIMIT_DEFAULT),
    ...(printDay ? { printDay } : {}),
    printedToday: printDay && Number.isFinite(printed) && printed > 0 ? printed : 0,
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

/**
 * 개발 실행에서 개발용 띠가 넣은 가짜 "오늘 인쇄 장수" (2026-12-09) — 마감 화면 · 흐름 확인용.
 * 메모리에만 둔다 — settings.json의 진짜 장수는 건드리지 않고, 앱을 다시 켜면 사라진다.
 * 설치판은 ipc.ts가 막는다.
 */
let devPrintedToday: number | undefined

export function setDevPrintedToday(value: number | null): DailyPrintStatus {
  if (value === null) {
    devPrintedToday = undefined
  } else {
    const n = Math.round(Number(value))
    devPrintedToday = Number.isFinite(n) ? Math.min(PAPER_ROLL_SHEETS, Math.max(0, n)) : undefined
  }
  return dailyPrintStatus()
}

/** 오늘 인쇄한 손님 네컷 수 · 한도 (2026-12-08) — 저장된 날짜가 오늘이 아니면 0장 */
export function dailyPrintStatus(): DailyPrintStatus {
  const day = localDay()
  const fake = devPrintedToday !== undefined
  const printed = fake ? (devPrintedToday as number) : current.printDay === day ? current.printedToday : 0
  const limit = current.dailyPrintLimit
  return { day, printed, limit, reached: printed >= limit, ...(fake ? { fake: true } : {}) }
}

/** 손님 네컷 1장 — 인쇄 요청이 성공했을 때만 (print.ts). 한도를 넘어도 센다 (분석이 실패해 넘겨 인쇄하는 경우) */
export async function countCustomerPrint(): Promise<void> {
  // 가짜 장수를 넣어 둔 동안은 가짜 장수에 더한다 — 진짜 장수(settings.json)는 그대로
  if (devPrintedToday !== undefined) {
    devPrintedToday += 1
    return
  }
  const { day, printed } = dailyPrintStatus()
  await saveSettings({ printDay: day, printedToday: printed + 1 })
}
