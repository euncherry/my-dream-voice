/**
 * src/main/config.ts — 키오스크 런타임 설정 (기계마다 다른 값)
 *
 * kiosk.config.json을 앱 시작 때 한 번 읽는다 (index.ts). 찾는 순서 — 처음 찾은 것을 쓴다:
 *   1. 설치 폴더 (exe 옆) — 개발 실행은 kiosk/ 폴더
 *   2. 앱 데이터 폴더 (<userData>/kiosk.config.json)
 *      ⚠️ 설치판을 다시 깔면(업그레이드) 설치 폴더가 통째로 비워져 1번 파일이 지워진다. 그러면 kiosk1 · 전송 실패 ·
 *         관리자 화면 잠김으로 조용히 돌게 되므로, 지워지지 않는 2번 자리에 두는 것을 권한다.
 * kioskId · serverUrl은 예전처럼 process.env로도 덮어쓸 수 있다 (MDV_KIOSK_ID · MDV_SERVER_URL).
 *
 * 어느 서버로 보내나 (2026-12-03 — 개발용 띠의 서버 스위치 · V2_BUILD_CHECKLIST 9-5):
 *   설치판      늘 설정 파일대로 — 주소가 있으면 진짜 서버. 스위치는 듣지 않는다
 *               (키오스크가 가짜로 바뀌면 메일은 안 나가는데 "보냄"으로 적힌다)
 *   개발 실행   **늘 가짜 서버(mock)로 시작한다** — 설정 파일에 주소가 있어도. 진짜로 보내려면 개발용 띠에서 매번 직접 켠다
 *               (진짜 서버는 보호자 메일을 실제로 보낸다 — 개발 중에 모르고 나가지 않게).
 *               처음부터 진짜로 띄우려면 MDV_SERVER=real (MDV_PRINT · MDV_CAMERA와 같은 식의 덮어쓰기)
 *   ⚠️ 서버 주소는 설정 파일 · 환경변수에서만 온다 — 코드에 적지 않는다 (공개 저장소)
 *
 * 형식 (2026-12-02):
 *   {
 *     "kioskId": "kiosk1",              // 기계 이름 — 영문 · 숫자 1~8자. 회차 번호 앞머리가 된다 ("dev"는 못 쓴다 — D-01 점검용)
 *     "serverUrl": "https://…",         // 백엔드 서버 주소 — 없으면 가짜 서버(mock). 설치판에서는 전송이 실패로 남는다
 *     "adminPassword": "…"              // D-02 [관리자] 비밀번호 — 숫자 4자리 이상 (화면에는 숫자판뿐이다). 없으면 관리자 화면이 열리지 않는다
 *   }
 *
 * ⚠️ 비밀번호는 메인 밖으로 내보내지 않는다 — 렌더러에는 "있는가"와 고칠 점(problems)만 알린다 (configStatus).
 */

import { app } from 'electron'
import { readFileSync } from 'node:fs'
import type { ConfigStatus, ServerTarget, ServerTargetState } from '../shared/types'

interface KioskConfigFile {
  kioskId?: unknown
  serverUrl?: unknown
  adminPassword?: unknown
}

/** D-01 점검 세션의 앞머리 — kioskId로 쓰면 그 기계의 손님 회차가 점검용으로 취급되어 지워지지도 다시 보내지지도 않는다 */
const RESERVED_KIOSK_ID = 'dev'

let state: { found: boolean; path: string; searched: string[]; problems: string[]; adminPassword?: string } = {
  found: false,
  path: '',
  searched: [],
  problems: [],
}

/** 메모장 · PowerShell이 붙이는 BOM을 보고 글자로 바꾼다 (UTF-8 BOM · UTF-16 LE/BE) — 그대로면 JSON.parse가 실패한다 */
function decode(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le')
  if (buf[0] === 0xfe && buf[1] === 0xff) return Buffer.from(buf.subarray(2)).swap16().toString('utf16le')
  return buf.toString('utf-8').replace(/^﻿/, '')
}

/** JSON 오류의 자리(줄 · 칸)만 — 파일 내용은 옮기지 않는다. 자리를 모르면 빈 글자 */
function jsonErrorPlace(text: string, e: Error): string {
  const at = /\bposition (\d+)/.exec(e.message)
  if (!at) return ''
  const before = text.slice(0, Number(at[1])).split('\n')
  return ` · ${before.length}번째 줄 ${before[before.length - 1]!.length + 1}번째 칸`
}

/** index.ts가 앱 시작 때 한 번 부른다 — candidates 순서로 찾아 처음 있는 파일을 읽는다 */
export function loadKioskConfig(candidates: string[]): void {
  const problems: string[] = []
  state = { found: false, path: candidates[0] ?? '', searched: candidates, problems }

  let raw: Buffer | null = null
  for (const path of candidates) {
    try {
      raw = readFileSync(path)
      state.path = path
      state.found = true
      break
    } catch (e) {
      // 없으면 다음 자리 — 있는데 못 읽는 것(권한 등)은 알린다
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        problems.push(`설정 파일을 읽을 수 없어요 — ${path} (${(e as Error).message})`)
      }
    }
  }
  if (!raw) return

  let cfg: KioskConfigFile
  try {
    const parsed: unknown = JSON.parse(decode(raw))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('{ … } 모양이 아니에요')
    cfg = parsed as KioskConfigFile
  } catch (e) {
    // 파일은 있는데 내용이 틀렸다 — "파일 없음"과 다르게 알린다 (쉼표 · 따옴표 실수가 흔하다)
    // ⚠️ 오류 글을 그대로 쓰지 않는다 — JSON.parse는 틀린 자리 앞뒤 글자를 인용해서, 비밀번호 · 서버 주소가 잠기지 않은
    //    점검 화면(D-01)과 로그에 나온다 (2026-12-03). 줄 · 칸만 알린다
    problems.push(`설정 파일의 내용을 읽을 수 없어요 (JSON 오류${jsonErrorPlace(decode(raw), e as Error)}) — 큰따옴표(") · 쉼표 · 중괄호를 확인해 주세요`)
    return
  }

  if (cfg.kioskId !== undefined) {
    const id = String(cfg.kioskId).trim()
    if (!/^[a-z0-9]{1,8}$/i.test(id)) {
      problems.push(`kioskId "${id}" — 영문 · 숫자 1~8자로 적어 주세요 (기본값 kiosk1로 동작 중)`)
    } else if (id.toLowerCase() === RESERVED_KIOSK_ID) {
      problems.push(`kioskId "${id}"는 쓸 수 없어요 — 점검용 이름이에요 (기본값 kiosk1로 동작 중)`)
    } else {
      process.env['MDV_KIOSK_ID'] = id
    }
  }

  if (typeof cfg.serverUrl === 'string' && cfg.serverUrl.trim()) {
    const url = cfg.serverUrl.trim().replace(/\/+$/, '') // 끝의 / 는 뗀다 — `${serverUrl}/api/...` 로 붙인다
    // 주소 값은 알림에 적지 않는다 — 잠기지 않은 점검 화면(D-01)과 로그에도 나온다 (2026-12-03)
    if (/^https?:\/\/\S+$/i.test(url) && URL.canParse(url)) process.env['MDV_SERVER_URL'] = url
    else problems.push('serverUrl — 올바른 주소가 아니에요 (http:// 또는 https:// 로 시작해야 해요)')
  }

  if (cfg.adminPassword !== undefined && cfg.adminPassword !== null && cfg.adminPassword !== '') {
    // 따옴표 없이 숫자로 적은 것(1234)도 받는다 — 흔한 실수다
    const password =
      typeof cfg.adminPassword === 'number' && Number.isFinite(cfg.adminPassword)
        ? String(cfg.adminPassword)
        : typeof cfg.adminPassword === 'string'
          ? cfg.adminPassword
          : null
    if (password === null) {
      problems.push('adminPassword — 따옴표로 감싼 숫자로 적어 주세요 (예: "482913")')
    } else if (!/^\d{4,}$/.test(password)) {
      // 화면에는 숫자판뿐이다 — 글자가 섞이면 관리자 화면을 열 수 없다
      problems.push('adminPassword — 숫자 4자리 이상으로 적어 주세요 (화면에는 숫자판뿐이에요). 지금은 관리자 화면이 잠겨 있어요')
    } else {
      state.adminPassword = password
    }
  }
}

/** 키오스크 식별자 — sessionId prefix · 리포트 kioskId */
export const kioskId = (): string => process.env['MDV_KIOSK_ID'] ?? 'kiosk1'

/** 설정 파일(또는 MDV_SERVER_URL)에 적힌 서버 주소 — 지금 그리로 보내는지와는 별개다 (serverUrl) */
const configuredServerUrl = (): string | undefined => process.env['MDV_SERVER_URL']

/** 개발 실행에서 고른 쪽 — 늘 가짜로 시작한다 (MDV_SERVER=real이면 진짜로 시작). 설치판에서는 쓰지 않는다 */
let devTarget: ServerTarget = process.env['MDV_SERVER'] === 'real' ? 'real' : 'mock'

/** 지금 어느 서버로 보내나 — 설치판: 설정 파일대로 · 개발 실행: 개발용 띠에서 고른 쪽 (주소가 없으면 늘 가짜) */
export function serverTarget(): ServerTarget {
  if (!configuredServerUrl()) return 'mock'
  return app.isPackaged || devTarget === 'real' ? 'real' : 'mock'
}

/**
 * 지금 보낼 백엔드 서버 주소 — 없으면 가짜 서버(mock)로 간다 (설치판은 가짜로 보내지 않고 실패로 남긴다 — server.ts sendReport).
 * 전송 · 다시 보내기 · 세션 열기 · 닫기가 모두 이 값을 본다 — 스위치를 바꾸면 그다음 요청부터 따른다.
 */
export const serverUrl = (): string | undefined => (serverTarget() === 'real' ? configuredServerUrl() : undefined)

/** 개발용 띠에 보여 줄 상태 */
export function serverTargetState(): ServerTargetState {
  const url = configuredServerUrl()
  return {
    target: serverTarget(),
    packaged: app.isPackaged,
    switchable: !app.isPackaged && Boolean(url),
    // 설치판에서는 주소를 띠에 보이지 않는다 — 주소는 비밀번호 뒤의 관리자 화면에서만
    ...(url && !app.isPackaged ? { url } : {}),
  }
}

/**
 * 개발용 띠의 서버 스위치 — 개발 실행에서만 듣는다.
 * 설치판에서는 던진다 (화면에 버튼이 남아 있어도 바뀌지 않게 — 메인이 마지막으로 막는다).
 */
export function setServerTarget(next: ServerTarget): ServerTargetState {
  if (app.isPackaged) throw new Error('설치판에서는 서버를 바꿀 수 없어요 — 설정 파일(kiosk.config.json)대로 보내요')
  if (next !== 'mock' && next !== 'real') throw new Error(`서버 스위치: 알 수 없는 값 (${String(next)})`)
  if (next === 'real' && !configuredServerUrl()) {
    throw new Error('설정 파일(kiosk.config.json)에 serverUrl이 없어요 — 진짜 서버로 바꿀 수 없어요')
  }
  devTarget = next
  // 주소는 로그에 쓰지 않는다
  console.log(`[config] 서버 → ${next === 'real' ? '진짜 서버 (보호자 메일이 실제로 나간다)' : '가짜 서버 (mock)'} — 개발용 띠`)
  return serverTargetState()
}

/** D-02 비밀번호 — 메인 안에서만 쓴다 */
export const adminPassword = (): string | undefined => state.adminPassword

/** 렌더러에 알려도 되는 설정 상태 (비밀번호 값은 빼고) */
export function configStatus(): ConfigStatus {
  const url = configuredServerUrl()
  return {
    found: state.found,
    path: state.path,
    searched: state.searched,
    problems: state.problems,
    kioskId: kioskId(),
    ...(url ? { serverUrl: url } : {}),
    serverTarget: serverTarget(),
    hasAdminPassword: Boolean(state.adminPassword),
  }
}
