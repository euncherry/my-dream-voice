/**
 * components/DevBar.tsx — 개발 전용 조작 바 (오른쪽 아래 고정)
 *
 * 운영 빌드에는 넣지 않는다 (D-01 [하드웨어 체크]와 같은 취급). 근거: V2_PLAN §3 D-01 행 · §5 · §6
 *  - 화면 이동: PAGE_SPEC v0.3 화면 번호 전체 (SCREEN_ORDER) · [D-01] 바로 가기
 *  - MOCK 분석 시나리오 (⚠️ 실제 분석은 이 값을 무시한다): 리포트 갈래(전부 잘 인식됨 / 일부 다르게 인식됨 / 전부 판단 보류 / 분석 실패) 확인
 *  - MOCK 받아쓰기: P-05 [발화] 다시 말하기 흐름 (직접 고르기 / 항상 통과 / 항상 실패)
 *  - 서버: 가짜 / 진짜 (2026-12-03 · V2_BUILD_CHECKLIST 9-5) — 개발 실행은 늘 가짜로 시작한다. 진짜는 설정 파일
 *    (kiosk.config.json)의 주소로 보내고 **보호자 메일이 실제로 나간다** — 켜져 있는 동안 접힌 띠에도 빨갛게 보인다.
 *    설치판에서는 바뀌지 않는다 (늘 설정 파일대로 — 메인이 막는다 · main/config.ts)
 *  - MOCK 서버: 연결됨 / 끊김 — P-02a [보호자 연결] 실패 경로 · P-07 전송 실패 경로 (가짜 서버일 때만 뜻이 있다)
 *  - 인쇄: 실제 / 가짜 (가짜는 종이를 쓰지 않는다)
 *  - 오늘 인쇄 · 남은 장수 (2026-12-08 · V2_BUILD_CHECKLIST 16단계) — 하루 인쇄 한도까지 남은 손님 네컷 장수.
 *    실제로 인쇄를 맡긴 손님 네컷만 센다 (가짜 인쇄 · D-01 시험 인쇄는 세지 않는다). 한도는 D-02에서 바꾼다
 *  - 화면 방향 토글: 가로 확정(SPEC T-2)이지만 세로 오버라이드를 눈으로 확인할 수 있게 남겨 둔다
 *
 * 손님 화면의 버튼을 가리지 않게 기본은 한 줄 요약이고, [펼치기]를 눌러야 조작이 나온다.
 */

import { useEffect, useState, type ReactNode } from 'react'
import { SCREEN_ORDER, SCREEN_TITLES, useSession, type MockSttMode, type ScreenId } from '../store/session'
import type {
  AgeGroup,
  AnalysisScenario,
  DailyPrintStatus,
  JobId,
  MockServerState,
  ServerTargetState,
  Session,
} from '@shared/types'

// ⚠️ 개발용 — 아래 목록 가운데 분석 시나리오는 지금 쓰이지 않는다 (실제 분석 main/analysis.ts는 이 값을 무시한다).

const SCENARIOS: { id: AnalysisScenario; label: string; short: string }[] = [
  { id: 'random', label: '랜덤', short: '랜덤' },
  { id: 'all-well', label: '전부 잘 인식됨', short: '전부 잘' },
  { id: 'some-different', label: '일부 다르게 인식됨', short: '일부 다르게' },
  { id: 'all-skipped', label: '전부 판단 보류', short: '전부 보류' },
  { id: 'fail', label: '분석 실패', short: '실패' },
]

const STT_MODES: { id: MockSttMode; label: string; short: string }[] = [
  { id: 'real', label: '실제 (사이드카)', short: '실제' },
  { id: 'manual', label: '직접 고르기 (버튼으로 지어냄)', short: '직접' },
]

type Network = MockServerState['network']

const NETWORK_LABEL: Record<Network, string> = { online: '연결됨', offline: '끊김' }

// ── 화면 건너뛰기 — 앞 화면들이 채웠을 값의 개발용 기본값 ──

const DEV_JOB: JobId = 'police'
const DEV_AGE: AgeGroup = '5'

/** 이 화면들로 갈 때는 세션에 아무것도 채우지 않는다 */
const NO_FILL: ReadonlySet<ScreenId> = new Set<ScreenId>(['D-01', 'D-02', 'P-00', 'P-01'])
/** B모드에만 있는 화면 */
const B_ONLY: ReadonlySet<ScreenId> = new Set<ScreenId>(['P-02', 'P-02a', 'P-03', 'P-05'])
/** P-03 [연령 선택]을 지난 화면 — B모드면 연령 구간이 있어야 한다 */
const AFTER_AGE: ReadonlySet<ScreenId> = new Set<ScreenId>(['P-04', 'P-05', 'P-06', 'P-07'])
/** P-04 [직업 선택]을 지난 화면 — 직업이 있어야 한다 */
const AFTER_JOB: ReadonlySet<ScreenId> = new Set<ScreenId>(['P-05', 'P-06', 'P-07'])

/** App.tsx가 듣는다 — 지금 화면을 다시 그린다 (개발용 · 2026-12-09) */
export const DEV_REMOUNT_EVENT = 'mdv:dev-remount'
/** 하루 인쇄 장수를 들어올 때 읽는 화면 — 가짜 장수를 넣으면 다시 그린다 */
const REMOUNT_ON_DAILY: ScreenId[] = ['P-00', 'P-01', 'P-02a']

export function DevBar(): ReactNode {
  const screen = useSession((s) => s.screen)
  const goto = useSession((s) => s.goto)
  const mockScenario = useSession((s) => s.mockScenario)
  const setMockScenario = useSession((s) => s.setMockScenario)
  const mockStt = useSession((s) => s.mockStt)
  const setMockStt = useSession((s) => s.setMockStt)
  const printMode = useSession((s) => s.printMode)
  const setPrintMode = useSession((s) => s.setPrintMode)

  const [open, setOpen] = useState(false)
  const [portrait, setPortrait] = useState(
    () => document.documentElement.dataset['orientation'] === 'portrait',
  )
  /** MOCK 서버 연결 상태 — 메인이 갖고 있다. null = 아직 못 읽음 */
  const [network, setNetwork] = useState<Network | null>(null)
  /** 어느 서버로 보내나 (가짜 / 진짜) — 메인이 갖고 있다. null = 아직 못 읽음 */
  const [server, setServer] = useState<ServerTargetState | null>(null)
  /** 다른 화면(D-02 · P-02a)도 지금 어느 서버인지 바로 알게 스토어에도 적는다 */
  const setServerTarget = useSession((s) => s.setServerTarget)
  /** 오늘 인쇄 · 하루 한도 — 메인(settings.json)이 갖고 있다. null = 아직 못 읽음 */
  const [daily, setDaily] = useState<DailyPrintStatus | null>(null)
  /** 가짜 장수 입력칸 (2026-12-09) */
  const [printedDraft, setPrintedDraft] = useState('')
  const [jumping, setJumping] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // MOCK: main/mock/server.ts 의 연결 상태를 읽는다.
  // 다른 화면의 개발용 버튼이 바꿨을 수 있어 화면이 바뀔 때 · 펼칠 때마다 다시 읽는다.
  useEffect(() => {
    let cancelled = false
    window.api.server
      .mockGet()
      .then((state) => {
        if (!cancelled) setNetwork(state.network)
      })
      .catch(() => undefined)
    window.api.server
      .targetGet()
      .then((state) => {
        if (cancelled) return
        setServer(state)
        setServerTarget(state.target)
      })
      .catch(() => undefined)
    // 인쇄가 끝나면 화면이 바뀌므로(P-07 → M-03) 화면마다 다시 읽으면 늘 지금 값이다
    window.api.print
      .daily()
      .then((status) => {
        if (!cancelled) setDaily(status)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [screen, open, setServerTarget])

  /**
   * 화면 이동. 흐름 중간 화면으로 건너뛰면 앞 화면들이 채웠을 값이 비어 있으므로
   * 개발용 기본값을 채운다 (이미 있는 값은 건드리지 않는다).
   *  - 세션 폴더가 없으면 새로 받는다 (P-00이 하는 일)
   *  - B모드 전용 화면으로 가면 B모드로
   *  - P-03을 지났는데 B모드면 연령 '5' · P-04를 지났으면 직업 '경찰관'(police)
   * 동의 · 보호자 연결 · 발화 · 사진은 채우지 않는다 — 예: P-07로 바로 가면 합성본이 없어
   * 인쇄 실패 경로가 된다 (그 경로 확인용으로 그대로 둔다).
   */
  async function jump(target: ScreenId): Promise<void> {
    if (jumping) return
    setError(null)

    if (NO_FILL.has(target)) {
      goto(target)
      return
    }

    setJumping(true)
    try {
      const before = useSession.getState().session
      if (!before.sessionId) {
        await useSession.getState().beginSession()
        // beginSession은 세션을 새로 만든다 — 그 전에 골라 둔 값(모드 · 연령 · 직업 등)은 되살린다
        const { sessionId: _id, paths: _paths, createdAt: _at, ...picked } = before
        useSession.getState().patch(picked)
      }

      const { session, patch } = useSession.getState()
      const fill: Partial<Session> = {}
      if (B_ONLY.has(target) && session.mode !== 'B') fill.mode = 'B'
      const mode = fill.mode ?? session.mode
      if (AFTER_AGE.has(target) && mode === 'B' && !session.ageGroup) fill.ageGroup = DEV_AGE
      if (AFTER_JOB.has(target) && !session.job) fill.job = DEV_JOB
      if (Object.keys(fill).length > 0) patch(fill)

      goto(target)
    } catch (e) {
      setError(`화면 이동 실패 — ${(e as Error).message}`)
    } finally {
      setJumping(false)
    }
  }

  function toggleOrientation(): void {
    const nextPortrait = !portrait
    setPortrait(nextPortrait)
    document.documentElement.dataset['orientation'] = nextPortrait ? 'portrait' : 'landscape'
  }

  function cycleScenario(): void {
    const i = SCENARIOS.findIndex((s) => s.id === mockScenario)
    setMockScenario(SCENARIOS[(i + 1) % SCENARIOS.length]!.id)
  }

  function cycleStt(): void {
    const i = STT_MODES.findIndex((m) => m.id === mockStt)
    setMockStt(STT_MODES[(i + 1) % STT_MODES.length]!.id)
  }

  /** MOCK: 서버 연결 끊김 흉내 — 끊김이면 서버 요청이 전부 실패한다 (main/mock/server.ts) */
  async function toggleNetwork(): Promise<void> {
    setError(null)
    try {
      const state = await window.api.server.mockSet({
        network: network === 'offline' ? 'online' : 'offline',
      })
      setNetwork(state.network)
    } catch (e) {
      setError(`MOCK 서버 설정 실패 — ${(e as Error).message}`)
    }
  }

  /**
   * 서버 스위치 — 가짜 ↔ 진짜. 진짜는 설정 파일의 서버로 보내고 보호자 메일이 실제로 나간다.
   * 바꾼 뒤의 상태는 메인이 돌려준 것을 그대로 쓴다 (설치판 · 주소 없음이면 메인이 거절한다).
   */
  async function toggleServer(): Promise<void> {
    if (!server?.switchable) return
    setError(null)
    try {
      const next = await window.api.server.targetSet(server.target === 'real' ? 'mock' : 'real')
      setServer(next)
      setServerTarget(next.target)
    } catch (e) {
      setError(`서버 바꾸기 실패 — ${(e as Error).message}`)
    }
  }

  const scenario = SCENARIOS.find((s) => s.id === mockScenario)
  const stt = STT_MODES.find((m) => m.id === mockStt)
  const networkLabel = network ? NETWORK_LABEL[network] : '…'
  const real = server?.target === 'real'
  /** 빨간 경고는 개발 실행에서만 — 설치판은 늘 진짜라 손님 화면에 경고가 계속 뜨게 된다 */
  const warnReal = real && !server?.packaged
  // 접힌 띠의 한 줄 — 가짜일 때만 MOCK 연결 상태를 같이 적는다
  const serverShort = !server
    ? '…'
    : real
      ? '진짜'
      : server.packaged
        ? '주소 없음(전송 안 됨)'
        : `가짜(${networkLabel})`
  const serverButton = !server
    ? '서버: …'
    : server.packaged
      ? `서버: ${real ? '진짜' : '주소 없음 — 전송 안 됨'} (설치판 · 설정 파일대로)`
      : real
        ? '서버: 진짜 — 누르면 가짜로'
        : server.url
          ? '서버: 가짜 — 누르면 진짜로'
          : '서버: 가짜 (설정 파일에 주소 없음)'
  const printLabel = printMode === 'real' ? '실제' : '가짜'
  const remaining = daily ? Math.max(0, daily.limit - daily.printed) : null
  /** 접힌 띠의 한 줄 — 한도에 닿으면 마감이라고 적는다 */
  const dailyShort = !daily
    ? '남은 …'
    : daily.paperOut
      ? `용지 0장 — 인쇄 마감 (${daily.printed}/${daily.limit})`
    : daily.reached
      ? `남은 0장 (오늘 마감 · ${daily.printed}/${daily.limit})`
      : `남은 ${remaining}장 (${daily.printed}/${daily.limit})`
  /** 가짜 장수를 넣어 둔 동안은 접힌 띠에도 적는다 (2026-12-09) */
  const dailyShortText = daily?.fake ? `${dailyShort} · 가짜` : dailyShort

  /** 오늘 인쇄 장수를 가짜로 넣는다 (개발 실행만 · 메모리에만) — null이면 진짜 장수로 (2026-12-09) */
  async function setFakePrinted(printed: number | null): Promise<void> {
    try {
      setDaily(await window.api.print.devSetToday(printed))
      setError(null)
      // 장수를 들어올 때 읽는 화면은 다시 그려 바로 보이게 — 흐름 중간(P-05~P-07)은 건드리지 않는다
      if (REMOUNT_ON_DAILY.includes(screen)) window.dispatchEvent(new Event(DEV_REMOUNT_EVENT))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  if (!open) {
    return (
      <div className="devbar devbar--closed">
        <span className="devbar__summary">
          DEV · {screen} · 분석 {scenario?.short} · 받아쓰기 {stt?.short} · 서버 {serverShort} · 인쇄{' '}
          {printLabel} ·{' '}
          <span className={daily?.reached ? 'devbar__daily devbar__daily--reached' : 'devbar__daily'}>
            {dailyShortText}
          </span>
        </span>
        {warnReal && <span className="devbar__real">진짜 서버 — 메일이 실제로 나가요</span>}
        <button onClick={() => void jump('D-01')}>← 점검 화면 (D-01)</button>
        <button onClick={() => setOpen(true)}>펼치기 ▲</button>
      </div>
    )
  }

  return (
    <div className="devbar devbar--open">
      <div className="devbar__row">
        <span className="devbar__label">개발용 조작 · 운영 빌드에는 없음</span>
        <button onClick={() => setOpen(false)}>접기 ▼</button>
      </div>

      <div className="devbar__row">
        <span className="devbar__label">화면 이동</span>
        <select
          value={screen}
          disabled={jumping}
          onChange={(e) => void jump(e.target.value as ScreenId)}
        >
          {SCREEN_ORDER.map((id) => (
            <option key={id} value={id}>
              {id} {SCREEN_TITLES[id]}
            </option>
          ))}
        </select>
        <button onClick={() => void jump('D-01')}>← 점검 화면 (D-01)</button>
      </div>

      <div className="devbar__row">
        <button onClick={cycleScenario}>MOCK 분석: {scenario?.label}</button>
        <button onClick={cycleStt}>MOCK 받아쓰기: {stt?.label}</button>
      </div>

      <div className="devbar__row">
        {warnReal && (
          <span className="devbar__real">
            진짜 서버로 보내요 — P-07에서 보호자 메일이 실제로 나가요 · {server?.url}
          </span>
        )}
        <button
          className={warnReal ? 'devbar__real-button' : undefined}
          onClick={() => void toggleServer()}
          disabled={!server?.switchable}
        >
          {serverButton}
        </button>
      </div>

      <div className="devbar__row">
        <button onClick={() => void toggleNetwork()} disabled={network === null || real || Boolean(server?.packaged)}>
          MOCK 서버: {server?.packaged ? '안 씀 (설치판)' : real ? '안 씀 (진짜 서버)' : networkLabel}
        </button>
        <button onClick={() => setPrintMode(printMode === 'real' ? 'fake' : 'real')}>
          인쇄: {printMode === 'real' ? '실제 (종이 씀)' : '가짜 (종이 안 씀)'}
        </button>
        <button onClick={toggleOrientation}>방향: {portrait ? '세로' : '가로'} (T-2)</button>
      </div>

      <div className="devbar__row">
        <span className={daily?.reached ? 'devbar__daily devbar__daily--reached' : 'devbar__daily'}>
          {daily
            ? `오늘(${daily.day}) 손님 네컷 ${daily.printed}장 인쇄${daily.fake ? ' (가짜로 넣음)' : ''} · 하루 ${daily.limit}장 · 남은 ${remaining}장${daily.paperOut ? ' · 남은 용지 0장' : ''}${daily.reached ? ' — 마감: A 막힘 · B는 사진을 메일로' : ''}`
            : '오늘 인쇄: …'}
        </span>
        <span className="devbar__label">가짜 인쇄는 세지 않음 · 한도는 D-02</span>
      </div>

      <div className="devbar__row">
        <span className="devbar__label">오늘 장수 가짜로</span>
        {(() => {
          const off = !daily || Boolean(server?.packaged)
          const limit = daily?.limit ?? 0
          const printed = daily?.printed ?? 0
          return (
            <>
              <button disabled={off} onClick={() => void setFakePrinted(0)}>0장</button>
              <button disabled={off || limit < 1} onClick={() => void setFakePrinted(limit - 1)}>
                {Math.max(0, limit - 1)}장 (1장 남음)
              </button>
              <button disabled={off} onClick={() => void setFakePrinted(limit)}>
                {limit}장 (마감)
              </button>
              <button disabled={off || printed <= 0} onClick={() => void setFakePrinted(printed - 1)}>−1</button>
              <button disabled={off} onClick={() => void setFakePrinted(printed + 1)}>+1</button>
              <input
                className="devbar__number"
                type="number"
                min={0}
                max={400}
                placeholder="장수"
                value={printedDraft}
                disabled={off}
                onChange={(e) => setPrintedDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && printedDraft.trim() !== '') void setFakePrinted(Number(printedDraft))
                }}
              />
              <button
                disabled={off || printedDraft.trim() === ''}
                onClick={() => void setFakePrinted(Number(printedDraft))}
              >
                넣기
              </button>
              <button disabled={off || !daily?.fake} onClick={() => void setFakePrinted(null)}>
                진짜 장수로
              </button>
            </>
          )
        })()}
        <span className="devbar__label">메모리에만 · 앱 다시 켜면 진짜 장수 · P-00 · P-01 · P-02a는 바로 다시 그림</span>
      </div>

      {error && <div className="devbar__error">{error}</div>}
    </div>
  )
}
