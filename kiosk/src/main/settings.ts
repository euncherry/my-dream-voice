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
 *   dailyPrintLimit  하루에 실제로 인쇄할 손님 네컷 수 (0~400 · 기본 50 — 2026-12-10 · 예전 100 · 2026-12-08) — 닿으면 P-01의 A를 막고 B는 사진을 메일로만
 *   printDay · printedToday  오늘(키오스크 PC 날짜 YYYY-MM-DD) 인쇄한 손님 네컷 수 — 날짜가 바뀌면 0부터
 *
 * 저장 (2026-12-10 · V2_BUILD_CHECKLIST 18단계): 임시 파일에 쓰고 디스크까지 밀어낸(sync) 뒤 바꿔 끼운다.
 * 진짜 파일을 다 쓰면 같은 방법으로 settings.json.bak도 쓴다 — 쓰는 순간 전원이 나가 한쪽이 깨져도 다른 쪽이 남는다.
 * 읽을 때 진짜 파일이 없거나 깨졌으면 백업을, 둘 다 안 되면 기본값을 쓴다 (오늘 인쇄 장수가 0으로 돌아가지 않게).
 *
 * ⚠️ 손님 데이터는 여기에 넣지 않는다.
 */

import { app } from 'electron'
import { mkdir, open, readFile, rename } from 'node:fs/promises'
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
  /** 개발용 띠 · 화면별 개발용 줄을 보이나 (2026-12-10 사용자 — D-02에서 켜고 끈다 · 기본 켬 = 예전 그대로) */
  devBar: boolean
  /** 키오스크 모드(화면 전체 · 창 단추 없음) — D-02에서 켜고 끈다 (2026-12-10). 없으면 기본: 설치판 켬 · 개발 실행 끔 */
  kioskMode?: boolean
}

let current: KioskSettings = {
  retentionDays: RETENTION_DAYS_DEFAULT,
  pastDataDirs: [],
  dailyPrintLimit: DAILY_PRINT_LIMIT_DEFAULT,
  printedToday: 0,
  devBar: true,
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
    devBar: raw.devBar !== false,
    ...(typeof raw.kioskMode === 'boolean' ? { kioskMode: raw.kioskMode } : {}),
  }
}

function backupPath(): string {
  return `${settingsPath()}.bak`
}

/** 파일 하나를 읽는다 — 없으면 'missing', 읽었는데 JSON 객체가 아니면(반쯤 쓴 파일 · 빈 파일) 'broken' */
async function readSettingsFile(path: string): Promise<Partial<KioskSettings> | 'missing' | 'broken'> {
  let text: string
  try {
    text = await readFile(path, 'utf-8')
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'broken'
  }
  try {
    const raw: unknown = JSON.parse(text)
    return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Partial<KioskSettings>) : 'broken'
  } catch {
    return 'broken'
  }
}

/** 앱 시작 때 한 번 — 진짜 파일이 없거나 깨졌으면 백업, 둘 다 안 되면 기본값 (2026-12-10) */
export async function loadSettings(): Promise<KioskSettings> {
  const main = await readSettingsFile(settingsPath())
  if (typeof main === 'object') {
    current = sanitize(main)
  } else {
    const backup = await readSettingsFile(backupPath())
    if (typeof backup === 'object') {
      current = sanitize(backup)
      console.warn(`[settings] settings.json ${main === 'missing' ? '없음' : '깨짐'} — 백업(settings.json.bak)에서 읽음`)
      // 진짜 파일을 바로 되살린다 — 다음 저장을 기다리는 동안 백업마저 깨지면 남는 것이 없다
      await saveSettings({}).catch((e: unknown) =>
        console.warn('[settings] 진짜 파일을 되살리지 못함', (e as Error).message),
      )
    } else {
      current = sanitize({})
      // 처음 켠 기계(둘 다 없음)는 조용히 · 하나라도 깨졌으면 알린다 — 오늘 인쇄 장수 · 한도 · 남은 용지가 기본값으로 돌아갔다
      if (main === 'broken' || backup === 'broken') {
        console.warn('[settings] settings.json · 백업 모두 읽지 못함 — 기본값으로 시작 (오늘 인쇄 0장 · 한도 · 남은 용지 다시 확인)')
      }
    }
  }
  const daily = dailyPrintStatus()
  console.log(`[settings] 오늘(${daily.day}) 손님 네컷 ${daily.printed}장 / 하루 ${daily.limit}장${daily.paperOut ? ' · 남은 용지 0장 — 인쇄 마감' : ''}`)
  return current
}

export function getSettings(): KioskSettings {
  return current
}

/** 앞의 저장이 끝난 뒤에 쓴다 — 인쇄 장수 빼기와 관리자 저장이 겹쳐도 같은 임시 파일을 두고 다투지 않게 (2026-12-03) */
let writing: Promise<void> = Promise.resolve()

/** 임시 파일에 쓰고 디스크까지 밀어낸 뒤 바꿔 끼운다 — 전원이 나가도 path는 앞의 내용이거나 새 내용 둘 중 하나 */
async function writeDurably(path: string, text: string): Promise<void> {
  const tmp = `${path}.tmp`
  const file = await open(tmp, 'w')
  try {
    await file.writeFile(text, 'utf-8')
    await file.sync()
  } finally {
    await file.close()
  }
  await rename(tmp, path)
}

async function writeCurrent(): Promise<void> {
  const path = settingsPath()
  await mkdir(dirname(path), { recursive: true })
  const text = JSON.stringify(current, null, 2)
  await writeDurably(path, text)
  // 진짜 파일이 다 써진 뒤에 백업 — 둘을 한꺼번에 쓰지 않아 어느 순간에도 하나는 멀쩡하다 (2026-12-10)
  // 백업을 못 써도 진짜 파일은 저장됐다 — 저장 실패로 돌려주지 않는다
  await writeDurably(backupPath(), text).catch((e: unknown) =>
    console.warn('[settings] 백업을 쓰지 못함', (e as Error).message),
  )
}

/** 바꾼 값만 넘긴다 — 진짜 파일 · 백업을 차례로 써서 반쯤 쓴 파일만 남는 일이 없게 */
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

/**
 * 오늘 인쇄한 손님 네컷 수 · 한도 (2026-12-08) — 저장된 날짜가 오늘이 아니면 0장.
 * 남은 용지가 0장이어도 마감이다 (2026-12-10 사용자 "남은 종이가 0장이 되어도 인쇄 마감으로") — 새 롤로 맞추면 풀린다.
 * 남은 용지를 한 번도 맞추지 않았으면("모름") 용지로는 마감하지 않는다.
 */
export function dailyPrintStatus(): DailyPrintStatus {
  const day = localDay()
  const fake = devPrintedToday !== undefined
  const printed = fake ? (devPrintedToday as number) : current.printDay === day ? current.printedToday : 0
  const limit = current.dailyPrintLimit
  const paperOut = current.paperLeft === 0
  return { day, printed, limit, reached: printed >= limit || paperOut, paperOut, ...(fake ? { fake: true } : {}) }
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
