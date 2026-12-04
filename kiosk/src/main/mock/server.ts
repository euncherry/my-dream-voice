/**
 * src/main/mock/server.ts — ⚠️ MOCK 백엔드 서버 (개발 실행용 가짜 서버)
 *
 * 서버가 할 대답을 앱 안에서 흉내 낸다. 화면 흐름(P-02a · P-07)만 돌려 보기 위한 것이다.
 * 진짜 서버로 보내는 길은 main/server.ts sendReportHttp — 개발 실행은 늘 이 가짜 서버로 시작한다 (2026-12-03 · main/config.ts serverTarget).
 *
 *   세션 열기        → 보호자 이메일을 받고 세션 번호를 준다. ⚠️ 주소를 저장하지도 로그에 쓰지도 않는다
 *                      (2026-11-24 카카오 로그인 없앰 — QR · 로그인 확인 없음)
 *   리포트 데이터    → 받았다고만 답한다 (내용은 버린다 — 로그에는 직업 · 나이 · 체험 시간 · 소리 개수 · 파일 크기만)
 *   연결 끊김 흉내   → DevBar [MOCK 서버: 끊김]이면 모든 요청이 실패한다
 *
 * 설치판은 리포트를 이리로 보내지 않는다 — 서버 주소가 없으면 전송 실패로 남긴다 (main/server.ts sendReport).
 */

import { randomBytes } from 'node:crypto'
import type { MockServerState, ReportData } from '../../shared/types'

/** 연결이 안 될 때 fetch가 던지는 것과 같은 꼴 — main/server.ts가 'offline'으로 바꾼다 */
export class MockNetworkError extends Error {
  constructor() {
    super('MOCK: 서버에 연결할 수 없음 (DevBar에서 끊김으로 설정됨)')
    this.name = 'MockNetworkError'
  }
}

/** 응답이 오기까지 — 화면의 "준비 중" 표시가 보이도록 */
const LATENCY_MS = 500
/** 끊겼을 때는 조금 더 걸려서 실패한다 */
const OFFLINE_LATENCY_MS = 1_200

interface MockSession {
  reportReceived: boolean
}

const state: MockServerState = { network: 'online' }
const sessions = new Map<string, MockSession>()

const log = (line: string): void => console.log(`[mock-server] ${line}`)
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function reach(): Promise<void> {
  if (state.network === 'offline') {
    await sleep(OFFLINE_LATENCY_MS)
    throw new MockNetworkError()
  }
  await sleep(LATENCY_MS)
}

/**
 * 2026-12-02 (PR #2 · 실제 서버와 같게): 서버는 세션 열기 없이 complete로 처음 그 회차를 본다.
 * 그래서 처음 보는 번호도 받는다 — 예전에는 openSession으로 연 번호만 받아 개발 모드 전송이 늘 실패했다.
 */
function find(sessionToken: string): MockSession {
  let session = sessions.get(sessionToken)
  if (!session) {
    session = { reportReceived: false }
    sessions.set(sessionToken, session)
  }
  return session
}

export const mockBackend = {
  async openSession(email: string): Promise<{ sessionToken: string }> {
    await reach()
    if (!email) throw new Error('MOCK: 이메일이 비어 있음')
    const sessionToken = randomBytes(12).toString('base64url')
    sessions.set(sessionToken, { reportReceived: false })
    // ⚠️ 주소는 어디에도 남기지 않는다 (CLAUDE.md 금지사항 4)
    log(`세션 열림 — 보호자 이메일 받음 (주소는 기록하지 않음 · 열려 있는 세션 ${sessions.size}개)`)
    return { sessionToken }
  },

  async sendReport(sessionToken: string, data: ReportData, bytes: { photo: number; pdf: number }): Promise<void> {
    await reach()
    const session = find(sessionToken)
    const again = session.reportReceived
    session.reportReceived = true
    log(
      `리포트 데이터 받음${again ? ' (이미 받은 회차)' : ''} — ${data.kioskId} · ${data.job} · 만 ${data.ageGroup} · ${data.durationSeconds}초 · 소리 ${data.observations.length}개` +
        ` · 네컷 ${Math.round(bytes.photo / 1024)}KB · PDF ${Math.round(bytes.pdf / 1024)}KB`,
    )
  },

  async closeSession(sessionToken: string): Promise<void> {
    // 서버에 세션 닫기는 없다 (main/server.ts closeSession). mock은 기억만 지운다
    if (sessions.delete(sessionToken)) log('세션 닫힘')
  },
}

// ── 개발용 조작 ──────────────────────────────────────────────

export function mockServerGet(): MockServerState {
  return { ...state }
}

export function mockServerSet(next: Partial<MockServerState>): MockServerState {
  if (next.network === 'online' || next.network === 'offline') {
    state.network = next.network
    log(`연결 상태 → ${state.network === 'online' ? '연결됨' : '끊김'}`)
  }
  return { ...state }
}
