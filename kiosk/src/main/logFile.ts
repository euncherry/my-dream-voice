/**
 * src/main/logFile.ts — 앱 로그를 파일로도 남긴다 (2026-12-04 · 키오스크 실기 시험용)
 *
 * 설치판은 터미널이 없어 console 출력이 어디에도 안 남는다. console.log · warn · error를 그대로 두고
 * <userData>/logs/app-YYYY-MM-DD.log 에도 한 줄씩 붙인다 (카메라 로그 camera-*.log와 같은 폴더).
 * 렌더러 로그는 index.ts가 console로 끌어오므로 같이 남는다.
 *
 * ⚠️ 이메일 · 받아쓴 글자는 원래 로그에 쓰지 않는다 (CLAUDE.md). 그래도 실수로 들어오면 안 되니
 *    파일에 쓰기 전에 이메일 꼴 · 인터넷 주소 꼴을 가린다.
 * 14일이 지난 app-*.log는 지운다 · 하루 20MB를 넘으면 그날은 더 쓰지 않는다 (디스크를 채우지 않게).
 */

import { app, shell } from 'electron'
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs'
import { cp, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { format } from 'node:util'
import { join } from 'node:path'

const KEEP_DAYS = 14
const MAX_BYTES_PER_DAY = 20 * 1024 * 1024

export function logDir(): string {
  return join(app.getPath('userData'), 'logs')
}

const today = (): string => {
  const d = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** 파일에 쓰기 전에 가린다 — 이메일 꼴 · http(s) 주소 꼴 (127.0.0.1 · localhost는 남긴다: 사이드카 · 카메라 점검에 필요) */
export function scrub(line: string): string {
  return line
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<이메일>')
    .replace(/https?:\/\/(?!127\.0\.0\.1|localhost)[^\s"'<>)]+/g, '<주소>')
}

let stream: WriteStream | null = null
let streamDate = ''
let written = 0
let full = false

function write(level: string, args: unknown[]): void {
  try {
    const date = today()
    if (date !== streamDate) {
      stream?.end()
      mkdirSync(logDir(), { recursive: true })
      stream = createWriteStream(join(logDir(), `app-${date}.log`), { flags: 'a' })
      stream.on('error', () => undefined) // 로그 실패로 앱이 멈추지 않게
      streamDate = date
      written = 0
      full = false
    }
    if (full) return
    const time = new Date().toTimeString().slice(0, 8)
    const line = `${time} ${level} ${scrub(format(...args))}\n`
    written += Buffer.byteLength(line)
    if (written > MAX_BYTES_PER_DAY) {
      full = true
      stream?.write(`${time} WARN [log] 오늘 로그가 ${MAX_BYTES_PER_DAY / 1024 / 1024}MB를 넘어 더 쓰지 않는다\n`)
      return
    }
    stream?.write(line)
  } catch {
    /* 로그 실패는 삼킨다 */
  }
}

/** 앱 시작 때 가장 먼저 한 번 */
export function startLogFile(): void {
  for (const [name, level] of [
    ['log', 'INFO'],
    ['info', 'INFO'],
    ['warn', 'WARN'],
    ['error', 'ERROR'],
  ] as const) {
    const original = console[name].bind(console)
    console[name] = (...args: unknown[]): void => {
      original(...args)
      write(level, args)
    }
  }
  process.on('uncaughtException', (e) => console.error('[main] 잡히지 않은 오류', e))
  process.on('unhandledRejection', (e) => console.error('[main] 처리되지 않은 거부', e))
  console.log(
    `[app] 시작 — 버전 ${app.getVersion()} · ${app.isPackaged ? '설치판' : '개발 실행'} · Electron ${process.versions.electron} · ${process.platform} ${process.getSystemVersion()}`,
  )
  void removeOldLogs()
}

async function removeOldLogs(): Promise<void> {
  try {
    const cutoff = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000
    for (const name of await readdir(logDir())) {
      if (!/^app-\d{4}-\d{2}-\d{2}\.log$/.test(name)) continue
      const path = join(logDir(), name)
      if ((await stat(path)).mtimeMs < cutoff) await rm(path, { force: true })
    }
  } catch {
    /* 폴더가 아직 없으면 지울 것도 없다 */
  }
}

/**
 * 관리자 화면 [로그 꺼내기] — 바탕화면에 MDV-로그-<날짜시각> 폴더를 만들어 logs 폴더(앱 · 카메라 로그)를 통째로 복사하고 연다.
 * 녹음 · 사진 · 이메일은 넣지 않는다 (로그 파일만).
 */
export async function exportLogs(): Promise<string> {
  const stamp = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  const name = `MDV-로그-${stamp.getFullYear()}${p(stamp.getMonth() + 1)}${p(stamp.getDate())}-${p(stamp.getHours())}${p(stamp.getMinutes())}${p(stamp.getSeconds())}`
  const dir = join(process.env['MDV_LOG_EXPORT_DIR'] ?? app.getPath('desktop'), name)
  console.log(`[log] 로그 꺼내기 — 바탕화면 ${name}`)
  await mkdir(dir, { recursive: true })
  await cp(logDir(), dir, { recursive: true })
  await writeFile(
    join(dir, '읽어 주세요.txt'),
    [
      `만든 때: ${stamp.toLocaleString('ko-KR')}`,
      `앱 버전: ${app.getVersion()}`,
      'app-*.log = 앱 로그 (화면 · 녹음 · 받아쓰기 · 전송) · camera-*.log = 카메라 로그',
      '이메일 · 서버 주소는 로그에 <이메일> · <주소>로 가려 적힌다. 녹음 · 사진은 들어 있지 않다.',
      '',
    ].join('\r\n'),
  )
  // 시험(MDV_LOG_EXPORT_DIR)에서는 탐색기를 띄우지 않는다
  if (!process.env['MDV_LOG_EXPORT_DIR']) {
    const failed = await shell.openPath(dir)
    if (failed) console.warn(`[log] 폴더를 열지 못함 — ${failed}`)
  }
  return dir
}
