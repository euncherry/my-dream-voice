/**
 * src/main/admin.ts — D-02 [관리자] (2026-12-02 · PAGE_SPEC D-02)
 *
 * 들어가기: P-00 왼쪽 위 모서리 3번 → 비밀번호(kiosk.config.json의 adminPassword).
 * 비밀번호가 맞으면 UNLOCK_MS 동안만 나머지 기능이 열린다 — 렌더러가 잠금을 건너뛰고 부르지 못하게 메인이 확인한다.
 * 거듭 틀리면 잠시 막는다 (5번 틀리면 1분, 그 뒤 틀릴 때마다 두 배 · 최대 10분) — 숫자판 비밀번호를 차례로 넣어 보지 못하게.
 *
 *   보관 일수   settings.json retentionDays (1~30 · 기본 3) — 바로 적용. 이미 남긴 회차는 길어지지 않는다 (retention.ts)
 *   저장 폴더   폴더 고르기 창 → 확인(아래) → settings.json dataDir — **다시 시작하면 적용**
 *               (진행 중인 회차 · 열려 있는 파일이 옛 폴더를 쓰고 있으므로). 옛 폴더는 pastDataDirs로 남겨 보관 일수대로 지운다
 *   남은 용지   settings.json paperLeft (2026-12-03) — 앱이 인쇄한 장수를 세어 뺀 값. 새 롤 = 400 · 직접 맞추기
 *   목록        retention.listRetained — 관찰 결과 · 받아쓰기 · 이메일 전체는 보내지 않는다
 *
 * 저장 폴더로 받지 않는 것: 네트워크 폴더 · 드라이브 맨 위 · USB 같은 이동식 디스크(아이 데이터가 들려 나간다) ·
 *   지금/예전 저장 폴더의 안쪽(회차 폴더 안 — 정리 때 통째로 지워진다) · 앱 설치 폴더 · 쓸 수 없는 폴더
 */

import { app, dialog, shell } from 'electron'
import { execFile } from 'node:child_process'
import { timingSafeEqual } from 'node:crypto'
import { access, mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, parse, resolve, sep } from 'node:path'
import { adminPassword, configStatus } from './config'
import { getMainWindow, kioskModeForced, kioskModeOn } from './index'
import { deleteAllRetained, getNextJobs, listRetained, pathKey, resendPending } from './retention'
import { clampDailyPrintLimit, clampRetentionDays, dailyPrintStatus, getSettings, saveSettings } from './settings'
import { PAPER_ROLL_SHEETS } from '../shared/constants'
import { defaultDataRoot, getDataRoot } from './storage'
import type {
  AdminChooseDirResult,
  AdminKeepAlive,
  AdminResendSummary,
  AdminStatus,
  AdminUnlockResult,
} from '../shared/types'

/** 비밀번호를 맞힌 뒤 열려 있는 시간 */
const UNLOCK_MS = 10 * 60 * 1000
/** 이만큼 틀리면 막기 시작한다 */
const FREE_ATTEMPTS = 5
const BLOCK_BASE_MS = 60_000
const BLOCK_MAX_MS = 10 * 60_000

let unlockedUntil = 0
/** 잠글 때마다 올린다 — 창을 띄워 둔 사이에 잠겼는지 알아보려고 */
let lockGeneration = 0
let failCount = 0
let blockedUntil = 0

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf-8')
  const y = Buffer.from(b, 'utf-8')
  return x.length === y.length && timingSafeEqual(x, y)
}

export function adminUnlock(password: unknown): AdminUnlockResult {
  const now = Date.now()
  if (now < blockedUntil) return { ok: false, waitSeconds: Math.ceil((blockedUntil - now) / 1000) }

  const expected = adminPassword()
  if (!expected || typeof password !== 'string') return { ok: false }
  if (sameText(password, expected)) {
    failCount = 0
    blockedUntil = 0
    unlockedUntil = now + UNLOCK_MS
    console.log('[admin] 비밀번호 확인 — 관리자 화면 열림')
    return { ok: true }
  }

  unlockedUntil = 0
  failCount++
  if (failCount >= FREE_ATTEMPTS) {
    const wait = Math.min(BLOCK_BASE_MS * 2 ** (failCount - FREE_ATTEMPTS), BLOCK_MAX_MS)
    blockedUntil = now + wait
    console.warn(`[admin] 비밀번호 ${failCount}번 틀림 — ${Math.round(wait / 1000)}초 동안 막음`)
    return { ok: false, waitSeconds: Math.ceil(wait / 1000) }
  }
  console.log(`[admin] 비밀번호 틀림 (${failCount}번째)`)
  return { ok: false }
}

export function adminLock(): void {
  unlockedUntil = 0
  lockGeneration++
}

function isUnlocked(): boolean {
  return Date.now() <= unlockedUntil
}

function assertUnlocked(): void {
  if (!isUnlocked()) throw new Error('관리자 잠김 — 비밀번호를 다시 입력해 주세요')
  unlockedUntil = Date.now() + UNLOCK_MS // 쓰는 동안은 계속 열어 둔다
}

/**
 * 손님 데이터가 있는 폴더를 여는 일(D-01 [폴더 열기] 등)을 설치판에서는 관리자 비밀번호 뒤로 둔다.
 * 2026-12-02부터 B 회차의 목소리 · 이메일 · 받아쓰기가 기기에 남는다 — 탐색기가 열리면 그대로 보인다.
 * 개발 실행에서는 막지 않는다.
 */
export function assertMayOpenFolders(): void {
  if (!app.isPackaged) return
  if (!isUnlocked()) {
    throw new Error('폴더 열기는 관리자 화면(대기 화면 왼쪽 위 모서리 3번 → 비밀번호)을 연 뒤에 할 수 있어요')
  }
  unlockedUntil = Date.now() + UNLOCK_MS // 쓰는 동안은 계속 열어 둔다
}

/**
 * D-01 [하드웨어 체크]는 관리자 화면 안에 있다 (2026-12-04 — 예전: 앱을 켜면 처음 뜨는 개발용 화면).
 * D-01은 손대는 동안 이것을 불러 잠금 시간을 늘리고, 잠겨 있으면 비밀번호 창(D-02)으로 보낸다.
 */
export function adminKeepAlive(): AdminKeepAlive {
  const unlocked = isUnlocked()
  if (unlocked) unlockedUntil = Date.now() + UNLOCK_MS
  return { unlocked, required: app.isPackaged }
}

export async function adminStatus(): Promise<AdminStatus> {
  assertUnlocked()
  const settings = getSettings()
  const current = resolve(getDataRoot())
  const chosen = settings.dataDir ? resolve(settings.dataDir) : undefined
  return {
    config: configStatus(),
    retentionDays: settings.retentionDays,
    dataDir: current,
    ...(chosen && pathKey(chosen) !== pathKey(current) ? { pendingDataDir: chosen } : {}),
    ...getNextJobs(),
    ...(settings.paperLeft !== undefined ? { paperLeft: settings.paperLeft } : {}),
    dailyPrint: dailyPrintStatus(),
    devBar: settings.devBar,
    kioskMode: kioskModeOn(),
    appVersion: app.getVersion(),
    packaged: app.isPackaged,
    ...(kioskModeForced() !== undefined ? { kioskForced: true } : {}),
    items: await listRetained(),
  }
}

export async function adminSetRetentionDays(days: unknown): Promise<AdminStatus> {
  assertUnlocked()
  await saveSettings({ retentionDays: clampRetentionDays(days) })
  console.log(`[admin] 보관 일수 → ${getSettings().retentionDays}일`)
  return adminStatus()
}

export async function adminSetPaperLeft(sheets: unknown): Promise<AdminStatus> {
  assertUnlocked()
  if (typeof sheets !== 'number' || !Number.isInteger(sheets) || sheets < 0 || sheets > PAPER_ROLL_SHEETS) {
    throw new Error(`장수는 0~${PAPER_ROLL_SHEETS}이에요`)
  }
  await saveSettings({ paperLeft: sheets })
  console.log(`[admin] 남은 용지 → ${sheets}장`)
  return adminStatus()
}

/** 개발용 띠 · 화면별 개발용 줄 켜기 · 끄기 (2026-12-10 사용자 "관리자 페이지에서 dev 모드 끄기 켜기") — 손님 흐름 · 장치 동작은 그대로 */
export async function adminSetDevBar(on: unknown): Promise<AdminStatus> {
  assertUnlocked()
  if (typeof on !== 'boolean') throw new Error('켜기 · 끄기만 돼요')
  await saveSettings({ devBar: on })
  console.log(`[admin] 개발용 띠 → ${on ? '켬' : '끔'}`)
  return adminStatus()
}

/** 하루 인쇄 한도 (2026-12-08) — 0~400. 오늘 인쇄 수는 그대로 둔다 */
export async function adminSetDailyPrintLimit(limit: unknown): Promise<AdminStatus> {
  assertUnlocked()
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 0 || limit > PAPER_ROLL_SHEETS) {
    throw new Error(`한도는 0~${PAPER_ROLL_SHEETS}장이에요`)
  }
  await saveSettings({ dailyPrintLimit: clampDailyPrintLimit(limit) })
  console.log(`[admin] 하루 인쇄 한도 → ${limit}장`)
  return adminStatus()
}

function powershell(command: string): Promise<string> {
  return new Promise((done) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', command],
      { timeout: 10_000, windowsHide: true },
      (err, stdout) => done(err ? '' : String(stdout).trim()),
    )
  })
}

/**
 * Windows — 그 드라이브가 안에 붙은 디스크인가. USB 외장 하드 · SSD는 DriveType이 Fixed로 나오므로 연결 방식(BusType)도 본다.
 * 확인이 안 되면 받지 않는다.
 */
async function fixedInternalDisk(path: string): Promise<{ ok: boolean; why?: string }> {
  const letter = parse(path).root.replace(/[:\\/]/g, '')
  if (!/^[a-z]$/i.test(letter)) return { ok: false, why: '드라이브를 알 수 없어요' }
  const driveType = await powershell(`(Get-Volume -DriveLetter ${letter}).DriveType`)
  if (driveType !== 'Fixed') return { ok: false, why: `고정 디스크가 아니에요 (${driveType || '확인 안 됨'})` }
  const bus = await powershell(`(Get-Partition -DriveLetter ${letter} | Get-Disk).BusType`)
  if (!bus) return { ok: false, why: '디스크 연결 방식을 확인할 수 없어요' }
  if (/^(USB|SD|MMC|1394|Virtual|File Backed Virtual|iSCSI)$/i.test(bus)) {
    return { ok: false, why: `이동식 · 외장 디스크예요 (${bus})` }
  }
  return { ok: true }
}

function isInside(child: string, parent: string): boolean {
  const c = pathKey(child)
  const p = pathKey(parent)
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep)
}

async function checkWritable(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  const probe = join(dir, `.mdv-write-test-${process.pid}`)
  await writeFile(probe, 'ok')
  await rm(probe, { force: true })
}

export async function adminChooseDataDir(): Promise<AdminChooseDirResult> {
  assertUnlocked()
  const generation = lockGeneration
  const win = getMainWindow()
  const options: Electron.OpenDialogOptions = {
    title: '회차를 저장할 폴더',
    defaultPath: dirname(getDataRoot()), // 회차 폴더들이 바로 보이지 않게 한 칸 위에서 연다
    properties: ['openDirectory', 'createDirectory'],
  }
  const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  // 창을 띄워 둔 사이에 잠겼으면(손대지 않아 대기 화면으로 돌아감) 고른 것을 받지 않는다 — 다음 손님이 누른 것일 수 있다
  if (generation !== lockGeneration || !isUnlocked()) {
    return { ok: false, error: '관리자 화면이 잠겨서 바꾸지 않았어요' }
  }
  const dir = picked.filePaths[0]
  if (picked.canceled || !dir) return { ok: false, canceled: true }

  const full = resolve(dir)
  if (!isAbsolute(full) || full.startsWith('\\\\')) return { ok: false, error: '네트워크 폴더는 쓸 수 없어요' }
  if (parse(full).root === full) return { ok: false, error: '드라이브 맨 위(예: D:\\)가 아니라 폴더를 골라 주세요' }

  const current = resolve(getDataRoot())
  const settings = getSettings()
  const knownRoots = [current, defaultDataRoot(), ...(settings.dataDir ? [settings.dataDir] : []), ...settings.pastDataDirs]
  if (pathKey(full) === pathKey(current)) return { ok: false, error: '지금 쓰고 있는 폴더예요' }
  // 저장 폴더의 안쪽(회차 폴더 안 등)은 받지 않는다 — 그 회차가 지워질 때 새 저장 폴더가 통째로 지워진다
  const parentRoot = knownRoots.find((root) => pathKey(full) !== pathKey(root) && isInside(full, root))
  if (parentRoot) return { ok: false, error: '저장 폴더의 안쪽은 고를 수 없어요 — 다른 자리의 폴더를 골라 주세요' }
  const installDir = app.isPackaged ? dirname(process.execPath) : null
  if (installDir && isInside(full, installDir)) {
    return { ok: false, error: '앱 설치 폴더 안은 고를 수 없어요 (앱을 다시 깔면 지워져요)' }
  }
  if (process.platform === 'win32') {
    const disk = await fixedInternalDisk(full)
    if (!disk.ok) return { ok: false, error: `이 드라이브는 쓸 수 없어요 — ${disk.why}` }
  }
  try {
    await checkWritable(full)
  } catch (e) {
    return { ok: false, error: `이 폴더에 쓸 수 없어요 — ${(e as Error).message}` }
  }

  // 지금 쓰는 폴더 · 전에 골라 둔 폴더를 예전 폴더로 남긴다 (남은 회차를 보관 일수대로 지우고 다시 보내려고)
  const past = [...settings.pastDataDirs, current, ...(settings.dataDir ? [settings.dataDir] : [])]
  const seen = new Set([pathKey(full)])
  const pastDataDirs = past.filter((d) => {
    const key = pathKey(d)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  await saveSettings({ dataDir: full, pastDataDirs })
  console.log('[admin] 저장 폴더 변경 — 다시 시작하면 적용')
  return { ok: true, dataDir: full, restartNeeded: true }
}

export async function adminResendNow(): Promise<AdminResendSummary> {
  assertUnlocked()
  return resendPending()
}

export async function adminDeleteAll(): Promise<number> {
  assertUnlocked()
  return deleteAllRetained()
}

/**
 * D-02 설정 상태 [폴더 열기] (2026-12-10 사용자) — kiosk.config.json이 있는 폴더를 탐색기로 연다.
 * 파일이 있으면 그 파일을 골라 둔 채로, 없으면 처음 찾는 자리(설치 폴더 → 앱 데이터 폴더) 중 있는 폴더를 연다.
 * 설정 파일 옆에는 관리자 비밀번호가 있다 — 관리자 잠금이 풀려 있을 때만 (개발 실행도 같다).
 */
export async function adminOpenConfigFolder(): Promise<string> {
  assertUnlocked()
  const config = configStatus()
  if (config.found) {
    shell.showItemInFolder(config.path)
    return config.path
  }
  for (const candidate of config.searched) {
    const dir = dirname(candidate)
    try {
      await access(dir)
    } catch {
      continue
    }
    const failed = await shell.openPath(dir)
    if (!failed) return dir
  }
  throw new Error('설정 파일 폴더를 찾지 못했어요')
}

/** 지금 쓰는 저장 폴더(회차 폴더 — 네컷 · 녹음 · result.json)를 탐색기로 연다 (2026-12-10 사용자 "저장 폴더에도 폴더 열기") */
export async function adminOpenDataFolder(): Promise<string> {
  assertUnlocked()
  const dir = resolve(getDataRoot())
  const failed = await shell.openPath(dir)
  if (failed) throw new Error(`저장 폴더를 열지 못했어요 — ${failed}`)
  return dir
}

/** 키오스크 모드 켜기 · 끄기 (2026-12-10 사용자 "키오스크 모드도 버튼으로") — 바로 창에 적용하고 다음 실행에도 남긴다 */
export async function adminSetKioskMode(on: unknown): Promise<AdminStatus> {
  assertUnlocked()
  if (typeof on !== 'boolean') throw new Error('켜기 · 끄기만 돼요')
  if (kioskModeForced() !== undefined) throw new Error('MDV_KIOSK 환경변수로 정해져 있어 여기서 바꿀 수 없어요')
  await saveSettings({ kioskMode: on })
  const win = getMainWindow()
  if (win) {
    if (on && win.isMinimized()) win.restore()
    win.setKiosk(on)
    if (!on && !win.isMaximized()) win.maximize() // 끄면 작업 표시줄이 보이는 큰 창으로
  }
  console.log(`[admin] 키오스크 모드 → ${on ? '켬' : '끔'}`)
  return adminStatus()
}

/** [최소화] (2026-12-10) — 직원이 바탕화면 · 다른 프로그램을 볼 때. 키오스크 창은 내려가지 않아 잠깐 풀고 내린다 · 다시 올리면 키오스크로 (index.ts) */
export function adminMinimize(): void {
  assertUnlocked()
  const win = getMainWindow()
  if (!win) throw new Error('창이 없어요')
  if (win.isKiosk()) win.setKiosk(false)
  win.minimize()
  console.log('[admin] 최소화')
}

/** [앱 종료] (2026-12-10) — 키오스크 모드에는 창 닫기 단추가 없다. 진행 중인 손님은 없다(관리자 화면이라) */
export function adminQuit(): void {
  assertUnlocked()
  console.log('[admin] 앱 종료')
  setTimeout(() => app.quit(), 100) // 응답을 먼저 돌려준다
}

export function adminRestart(): void {
  assertUnlocked()
  // 개발 실행은 다시 띄우면 개발 서버가 같이 꺼져 빈 창이 된다 — 손으로 다시 켠다
  if (!app.isPackaged) throw new Error('개발 실행에서는 다시 시작하지 않아요 — npm run dev를 다시 켜 주세요')
  // 포터블 실행 파일은 임시 폴더에 풀린 exe가 아니라 원래 파일로 다시 띄운다
  const portable = process.env['PORTABLE_EXECUTABLE_FILE']
  app.relaunch(portable ? { execPath: portable } : undefined)
  app.exit(0)
}
