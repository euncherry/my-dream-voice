/**
 * D-02 [관리자] — 직원용 · 2026-12-02 (PAGE_SPEC D-02 · SPEC §6-1 · §10-2)
 *
 * 들어오는 길: P-00 왼쪽 위 모서리를 1.5초 안에 3번 → 이 화면의 비밀번호 창.
 * 비밀번호는 기계마다 kiosk.config.json의 adminPassword — 확인은 메인이 한다(admin.ts). 없으면 열리지 않는다.
 *
 *   ① 보관 일수 (1~30 · 기본 3) — B 회차의 목소리 원본 · 분석 결과 · 이메일 · 네컷을 기기에 두는 날 수
 *   ② 저장 폴더 — 고정 디스크만 · 다시 시작하면 적용
 *   ③ 설정 상태 — 기계 이름 · 서버 주소 · 설정 파일 · [폴더 열기] (2026-12-10 — 설정 파일이 있는 폴더)
 *   ④ 보관 목록 — 날짜 · 직업 · 연령 · 전송 상태 · 지울 날 · 가린 이메일 (관찰 결과 · 받아쓰기는 보이지 않는다)
 *   ⑤ [지금 다시 보내기] · ⑥ [지금 모두 지우기]
 *   ⑦ 남은 용지 (2026-12-03) — 앱이 인쇄한 장수를 세어 뺀 값 · [새 롤 끼움] · [장수 고치기] · ⑧ [닫기]
 *   ⑨ [하드웨어 점검] (2026-12-04) — D-01로. 잠금을 풀어 둔 채로 가고, D-01에서 돌아오면 비밀번호를 다시 묻지 않는다
 *
 * 🎨 디자인 전 — 동작만 되는 임시 화면이다 (V2_BUILD_CHECKLIST 8단계 디자인 요청).
 * 손대지 않고 60초가 지나면 잠그고 P-00으로 돌아간다 (손님이 이 화면을 보지 않게).
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Screen } from '../components/Screen'
import { cameFrom, useSession } from '../store/session'
import { DAILY_PRINT_LIMIT_DEFAULT, PAPER_LOW_SHEETS, PAPER_ROLL_SHEETS } from '@shared/constants'
import { ageGroupLabel, jobLabel } from '@shared/jobs'
import type { AdminStatus, ConfigStatus, RetainedItem } from '@shared/types'
import '../styles/d02.css'
import { setDevVisible } from '../devVisible'

/** 손대지 않으면 잠그고 대기 화면으로 */
const IDLE_MS = 60_000
const PIN_MAX = 32

const SEND_LABEL: Record<RetainedItem['send'], string> = {
  sent: '보냄',
  failed: '못 보냄',
  pending: '보내는 중 · 대기',
  none: '보낼 것 없음',
}

function when(iso?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function D02Admin(): ReactNode {
  const goto = useSession((s) => s.goto)
  /** 개발용 띠가 알려 준 지금 서버 — 이 화면을 연 채로 스위치를 바꿔도 낡은 값이 보이지 않게 */
  const liveTarget = useSession((s) => s.serverTarget)

  const [config, setConfig] = useState<ConfigStatus | null>(null)
  const [unlocked, setUnlocked] = useState(false)
  const [pin, setPin] = useState('')
  const [pinError, setPinError] = useState<string | null>(null)
  const [status, setStatus] = useState<AdminStatus | null>(null)
  const [days, setDays] = useState(3)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** [앱 종료]를 한 번 누른 상태 — 4초 안에 한 번 더 누르면 끈다 (2026-12-10) */
  const [quitArmed, setQuitArmed] = useState(false)
  useEffect(() => {
    if (!quitArmed) return
    const t = window.setTimeout(() => setQuitArmed(false), 4000)
    return () => window.clearTimeout(t)
  }, [quitArmed])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmRoll, setConfirmRoll] = useState(false)
  /** [장수 고치기]로 맞추는 중인 값 (고치는 중이 아니면 null) */
  const [sheets, setSheets] = useState<number | null>(null)
  /** [한도 바꾸기]로 맞추는 중인 하루 인쇄 한도 (바꾸는 중이 아니면 null · 2026-12-08) */
  const [limitDraft, setLimitDraft] = useState<number | null>(null)

  const close = useCallback((): void => {
    void window.api.admin.lock().catch(() => undefined)
    setPin('')
    goto('P-00')
  }, [goto])

  // 이 화면을 어떻게 떠나든(닫기 · 손대지 않음 · 개발용 화면 이동) 메인의 잠금을 다시 건다 — store/session.ts가
  // 화면이 바뀔 때 건다. 단 [하드웨어 점검](D-01)으로 갈 때는 잠그지 않는다 — D-01은 관리자 화면 안이다 (2026-12-04)

  // D-01에서 돌아왔으면 잠금이 풀려 있다 — 비밀번호를 다시 묻지 않는다.
  // D-01에서 온 때만 본다 — 화면을 다시 읽어 P-00부터 시작했으면 앞 화면이 없어 늘 비밀번호를 묻는다
  useEffect(() => {
    if (cameFrom() !== 'D-01') return
    let cancelled = false
    window.api.admin.keepAlive().then(
      (s) => {
        if (cancelled || !s.unlocked) return
        setUnlocked(true)
        void refresh()
      },
      () => undefined,
    )
    return () => {
      cancelled = true
    }
    // refresh는 아래에서 정의된다 — 처음 한 번만 확인한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 손대지 않으면 닫는다
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const poke = useCallback((): void => {
    if (idleTimer.current) clearTimeout(idleTimer.current)
    idleTimer.current = setTimeout(close, IDLE_MS)
  }, [close])
  useEffect(() => {
    poke()
    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current)
    }
  }, [poke])

  useEffect(() => {
    void window.api.system.envInfo().then((env) => setConfig(env.config), () => setConfig(null))
  }, [])

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const next = await window.api.admin.status()
      setStatus(next)
      setDays(next.retentionDays)
    } catch (e) {
      // 잠김(10분 지남) — 비밀번호 창으로
      setUnlocked(false)
      setStatus(null)
      setPinError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
    }
  }, [])

  async function submitPin(): Promise<void> {
    if (!pin || busy) return
    setBusy(true)
    try {
      const result = await window.api.admin.unlock(pin)
      setPin('')
      if (!result.ok) {
        setPinError(
          result.waitSeconds
            ? `여러 번 틀렸어요 — ${Math.ceil(result.waitSeconds / 60)}분 뒤에 다시 해 주세요`
            : '비밀번호가 달라요',
        )
        return
      }
      setPinError(null)
      setUnlocked(true)
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  async function run(label: string, work: () => Promise<string | void>): Promise<void> {
    if (busy) return
    setBusy(true)
    setMessage(`${label} 중…`)
    try {
      const done = await work()
      setMessage(done ?? `${label} 완료`)
      await refresh()
    } catch (e) {
      setMessage(`${label} 실패 — ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  // ── 비밀번호 창 ─────────────────────────────────────────────
  if (!unlocked) {
    const noPassword = config && !config.hasAdminPassword
    return (
      <Screen id="D-02" note="직원용">
        <div className="d02" onPointerDown={poke}>
          <div className="d02-lock">
            <h1 className="d02-title">관리자</h1>
            {noPassword ? (
              <div className="d02-warn">
                <p>
                  관리자 비밀번호가 없어서 열 수 없어요 — <code>kiosk.config.json</code>에{' '}
                  <code>"adminPassword"</code>(숫자 4자리 이상)를 넣어 주세요
                </p>
                {config.problems.map((problem) => (
                  <p key={problem}>⚠ {problem}</p>
                ))}
                {!config.found && <p>설정 파일을 찾지 못했어요. 찾아본 곳: {config.searched.join(' · ')}</p>}
              </div>
            ) : (
              <>
                <p className="d02-sub">비밀번호를 입력해 주세요</p>
                <input
                  className="d02-pin"
                  type="password"
                  value={pin}
                  autoFocus
                  maxLength={PIN_MAX}
                  onChange={(e) => {
                    setPin(e.target.value)
                    setPinError(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void submitPin()
                  }}
                  aria-label="관리자 비밀번호"
                />
                {pinError && <p className="d02-error">{pinError}</p>}
                <div className="d02-keypad">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                    <button key={d} type="button" onClick={() => setPin((p) => (p + d).slice(0, PIN_MAX))}>
                      {d}
                    </button>
                  ))}
                  <button type="button" onClick={() => setPin((p) => p.slice(0, -1))}>
                    ⌫
                  </button>
                  <button type="button" onClick={() => setPin((p) => (p + '0').slice(0, PIN_MAX))}>
                    0
                  </button>
                  <button type="button" className="d02-primary" disabled={busy || !pin} onClick={() => void submitPin()}>
                    확인
                  </button>
                </div>
              </>
            )}
            <button type="button" className="d02-close" onClick={close}>
              닫기
            </button>
          </div>
        </div>
      </Screen>
    )
  }

  // ── 관리 ─────────────────────────────────────────────────────
  const items = status?.items ?? []
  const failed = items.filter((i) => i.send === 'failed' || i.send === 'pending').length
  const problems = status?.config.problems ?? []
  const paperLeft = status?.paperLeft

  /** 남은 장수 저장 — 새 롤 · 고치기 */
  function savePaper(count: number): void {
    setConfirmRoll(false)
    setSheets(null)
    void run('남은 용지 저장', async () => {
      await window.api.admin.setPaperLeft(count)
      return `남은 용지를 ${count}장으로 맞췄어요`
    })
  }

  /** 하루 인쇄 한도 저장 (2026-12-08) */
  function saveLimit(limit: number): void {
    setLimitDraft(null)
    void run('하루 인쇄 한도 저장', async () => {
      await window.api.admin.setDailyPrintLimit(limit)
      return `하루 인쇄 한도를 ${limit}장으로 맞췄어요`
    })
  }
  const daily = status?.dailyPrint

  return (
    <Screen id="D-02" note="직원용 · 🎨 디자인 전">
      <div className="d02" onPointerDown={poke}>
        <header className="d02-head">
          <h1 className="d02-title">
            관리자
            {/* 앱 버전 (2026-12-10 사용자 "관리자 페이지에 버전 몇인지 적어") — 키오스크에 어느 설치판이 깔렸는지 */}
            {status && (
              <span className="d02-version">
                v{status.appVersion} · {status.packaged ? '설치판' : '개발 실행'}
              </span>
            )}
          </h1>
          <button type="button" className="d02-close" onClick={close}>
            닫기
          </button>
        </header>

        {message && <p className="d02-message">{message}</p>}
        {problems.map((problem) => (
          <p key={problem} className="d02-warn">
            ⚠ {problem}
          </p>
        ))}

        <section className="d02-panel d02-paper">
          <div className="d02-list__head">
            <h2>
              남은 용지{' '}
              {paperLeft === undefined ? (
                <span className="d02-bad">모름</span>
              ) : (
                <span className={paperLeft <= PAPER_LOW_SHEETS ? 'd02-bad' : undefined}>
                  {paperLeft}장 / {PAPER_ROLL_SHEETS}장
                </span>
              )}
            </h2>
            <div className="d02-actions">
              {sheets !== null ? (
                <>
                  {[-50, -10, -1].map((step) => (
                    <button
                      key={step}
                      type="button"
                      disabled={busy || sheets <= 0}
                      onClick={() => setSheets((n) => Math.max(0, (n ?? 0) + step))}
                    >
                      −{-step}
                    </button>
                  ))}
                  <strong className="d02-sheets">{sheets}장</strong>
                  {[1, 10, 50].map((step) => (
                    <button
                      key={step}
                      type="button"
                      disabled={busy || sheets >= PAPER_ROLL_SHEETS}
                      onClick={() => setSheets((n) => Math.min(PAPER_ROLL_SHEETS, (n ?? 0) + step))}
                    >
                      +{step}
                    </button>
                  ))}
                  <button type="button" className="d02-primary" disabled={busy} onClick={() => savePaper(sheets)}>
                    저장
                  </button>
                  <button type="button" onClick={() => setSheets(null)}>
                    취소
                  </button>
                </>
              ) : confirmRoll ? (
                <>
                  <button
                    type="button"
                    className="d02-primary"
                    disabled={busy}
                    onClick={() => savePaper(PAPER_ROLL_SHEETS)}
                  >
                    네, {PAPER_ROLL_SHEETS}장으로 바꾸기
                  </button>
                  <button type="button" onClick={() => setConfirmRoll(false)}>
                    취소
                  </button>
                </>
              ) : (
                <>
                  <button type="button" disabled={busy || !status} onClick={() => setConfirmRoll(true)}>
                    새 롤 끼움
                  </button>
                  <button
                    type="button"
                    disabled={busy || !status}
                    onClick={() => setSheets(paperLeft ?? PAPER_ROLL_SHEETS)}
                  >
                    장수 고치기
                  </button>
                </>
              )}
            </div>
          </div>
          <p className="d02-help">
            {paperLeft === undefined
              ? '아직 맞추지 않았어요 — [새 롤 끼움]이나 [장수 고치기]를 누르면 그때부터 세요'
              : '앱이 인쇄한 장수를 세어 뺀 값이에요. 롤을 갈면 [새 롤 끼움]을 눌러 주세요 · 실제와 다르면 [장수 고치기]'}
          </p>
        </section>

        {/* 하루 인쇄 한도 (2026-12-08 · SPEC 12-08) — 손님 네컷만 센다 · 닿으면 A를 막고 B는 사진을 메일로 */}
        <section className="d02-panel d02-paper">
          <div className="d02-list__head">
            <h2>
              오늘 인쇄{' '}
              {daily ? (
                <span className={daily.reached ? 'd02-bad' : undefined}>
                  {daily.printed}장 / 하루 {daily.limit}장
                </span>
              ) : (
                '—'
              )}
            </h2>
            <div className="d02-actions">
              {limitDraft !== null ? (
                <>
                  {[-50, -10, -1].map((step) => (
                    <button
                      key={step}
                      type="button"
                      disabled={busy || limitDraft <= 0}
                      onClick={() => setLimitDraft((n) => Math.max(0, (n ?? 0) + step))}
                    >
                      −{-step}
                    </button>
                  ))}
                  <strong className="d02-sheets">{limitDraft}장</strong>
                  {[1, 10, 50].map((step) => (
                    <button
                      key={step}
                      type="button"
                      disabled={busy || limitDraft >= PAPER_ROLL_SHEETS}
                      onClick={() => setLimitDraft((n) => Math.min(PAPER_ROLL_SHEETS, (n ?? 0) + step))}
                    >
                      +{step}
                    </button>
                  ))}
                  <button type="button" className="d02-primary" disabled={busy} onClick={() => saveLimit(limitDraft)}>
                    저장
                  </button>
                  <button type="button" onClick={() => setLimitDraft(null)}>
                    취소
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy || !daily}
                  onClick={() => setLimitDraft(daily?.limit ?? DAILY_PRINT_LIMIT_DEFAULT)}
                >
                  한도 바꾸기
                </button>
              )}
            </div>
          </div>
          <p className="d02-help">
            {daily?.paperOut
              ? '남은 용지가 0장이라 인쇄 마감이에요 — 손님 화면에서 "네컷 사진 찍기"가 막히고, "목소리도 분석받기"는 인쇄 없이 사진을 메일로 보내요. 용지를 갈고 [새 롤 끼움]을 누르면 풀려요'
              : daily?.reached
              ? '오늘 한도에 닿았어요 — 손님 화면에서 "네컷 사진 찍기"가 막히고, "목소리도 분석받기"는 인쇄 없이 사진을 메일로 보내요'
              : '손님 네컷만 세요 (테스트 인쇄 · 가짜 인쇄 · 실패한 인쇄는 안 셈) · 이 PC 날짜가 바뀌면 0부터 · 한도에 닿으면 "네컷 사진 찍기"를 막고 "목소리도 분석받기"는 사진을 메일로'}
          </p>
        </section>

        <div className="d02-grid">
          <section className="d02-panel">
            <h2>보관 일수</h2>
            <p className="d02-help">
              B 회차의 목소리 원본 · 분석 결과 · 보호자 이메일 · 네컷을 기기에 두는 날 수 (지나면 자동 삭제). 동의 화면의 "최대
              ○일"이 이 값으로 바뀌어요. 올려도 이미 남긴 회차는 길어지지 않아요
            </p>
            <div className="d02-stepper">
              <button type="button" disabled={busy || days <= 1} onClick={() => setDays((d) => Math.max(1, d - 1))}>
                −
              </button>
              <strong>{days}일</strong>
              <button type="button" disabled={busy || days >= 30} onClick={() => setDays((d) => Math.min(30, d + 1))}>
                +
              </button>
              <button
                type="button"
                className="d02-primary"
                disabled={busy || days === status?.retentionDays}
                onClick={() =>
                  void run('보관 일수 저장', async () => {
                    await window.api.admin.setRetentionDays(days)
                    return `보관 일수 ${days}일로 저장했어요`
                  })
                }
              >
                저장
              </button>
            </div>
          </section>

          <section className="d02-panel">
            <h2>저장 폴더</h2>
            <p className="d02-path">{status?.dataDir ?? '—'}</p>
            {status?.pendingDataDir && (
              <p className="d02-warn">
                다음 시작부터: {status.pendingDataDir}
                <br />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run('다시 시작', () => window.api.admin.restart())}
                >
                  지금 다시 시작
                </button>
              </p>
            )}
            {/* 지금 쓰는 저장 폴더를 탐색기로 (2026-12-10 사용자) — 손님 회차 폴더(네컷 · 녹음 · result.json)가 쌓이는 곳 */}
            <button
              type="button"
              disabled={busy || !status?.dataDir}
              onClick={() =>
                void run('폴더 열기', async () => {
                  const opened = await window.api.admin.openDataFolder()
                  return `폴더를 열었어요 — ${opened}`
                })
              }
            >
              폴더 열기
            </button>{' '}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run('폴더 바꾸기', async () => {
                  const r = await window.api.admin.chooseDataDir()
                  if (r.ok) return `저장 폴더를 바꿨어요 — 다시 시작하면 적용돼요`
                  if (r.canceled) return '바꾸지 않았어요'
                  throw new Error(r.error ?? '바꿀 수 없어요')
                })
              }
            >
              폴더 바꾸기
            </button>
          </section>

          <section className="d02-panel">
            <h2>하드웨어 점검</h2>
            <p>카메라 · 마이크 · 스피커 · 프린터를 확인하고, 마이크 비교 녹음 · 테스트 인쇄를 해요. 점검 화면에서도 [폴더 열기]가 돼요.</p>
            <button type="button" disabled={busy} onClick={() => goto('D-01')}>
              하드웨어 점검 (D-01)
            </button>
          </section>

          <section className="d02-panel">
            <h2>로그</h2>
            <p>앱 · 카메라 로그를 바탕화면 폴더로 꺼내요. 이메일 · 서버 주소는 가려 적혀 있고, 녹음 · 사진은 들어가지 않아요.</p>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run('로그 꺼내기', async () => {
                  const dir = await window.api.admin.exportLogs()
                  return `바탕화면에 꺼냈어요 — ${dir}`
                })
              }
            >
              로그 꺼내기
            </button>
          </section>

          <section className="d02-panel">
            <h2>설정 상태</h2>
            <dl className="d02-dl">
              <dt>기계 이름</dt>
              <dd>{status?.config.kioskId ?? '—'}</dd>
              <dt>서버</dt>
              <dd>
                {status?.config.serverUrl ?? <span className="d02-bad">없음 — 가짜 서버 (메일이 나가지 않아요)</span>}
                {/* 개발 실행은 주소가 있어도 가짜 서버로 시작한다 (개발용 띠의 서버 스위치 — 2026-12-03) */}
                {status?.config.serverUrl && (liveTarget ?? status.config.serverTarget) === 'mock' && (
                  <span className="d02-bad"> — 지금은 가짜 서버로 보내요 (개발 실행 · 개발용 띠에서 바꿔요)</span>
                )}
              </dd>
              <dt>설정 파일</dt>
              <dd>{status?.config.found ? status.config.path : <span className="d02-bad">없음</span>}</dd>
              <dt>다음 자동 지우기</dt>
              <dd>{when(status?.nextCleanupAt)}</dd>
              <dt>다음 자동 다시 보내기</dt>
              <dd>{when(status?.nextResendAt)}</dd>
            </dl>
            {/* 설정 파일이 있는 폴더를 탐색기로 (2026-12-10 사용자) — 없으면 찾는 자리 폴더 */}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run('폴더 열기', async () => {
                  const opened = await window.api.admin.openConfigFolder()
                  return `폴더를 열었어요 — ${opened}`
                })
              }
            >
              폴더 열기
            </button>
          </section>

          {/* 개발용 띠 켜기 · 끄기 (2026-12-10 사용자 "dev 모드 끄기 켜기 · 설정 상태 옆 · 카드 색 조금 다르게") —
              화면 아래 개발용 띠 · 화면별 개발용 줄만 숨긴다. 카메라 · 인쇄 · 서버 · 손님 흐름은 그대로 */}
          <section className={`d02-panel d02-dev${status?.devBar ? ' is-on' : ''}`}>
            <h2>
              개발 모드 <span className="d02-dev__state">{status ? (status.devBar ? '켜짐' : '꺼짐') : '—'}</span>
            </h2>
            <p className="d02-help">
              {status?.devBar
                ? '화면 아래 개발용 띠(DEV · 화면 이동 · 가짜 장수 등)와 화면별 개발용 줄이 보여요. 손님을 받을 때는 꺼 주세요'
                : '개발용 띠가 숨겨져 있어요 — 손님 화면 그대로예요. 다시 보려면 켜 주세요'}
            </p>
            <button
              type="button"
              className={status?.devBar ? undefined : 'd02-primary'}
              disabled={busy || !status}
              onClick={() =>
                void run('개발 모드', async () => {
                  const on = !status?.devBar
                  const next = await window.api.admin.setDevBar(on)
                  setDevVisible(next.devBar)
                  return on ? '개발 모드를 켰어요 — 화면 아래 개발용 띠가 보여요' : '개발 모드를 껐어요 — 개발용 띠를 숨겼어요'
                })
              }
            >
              {status?.devBar ? '끄기' : '켜기'}
            </button>
          </section>
        </div>

        {/* 앱 창 — [최소화] · [앱 종료] (2026-12-10 사용자 "닫기 누르다가 실수로 누를 거 같아 · 카드 줄과 보관 목록 사이에") —
            설치판은 키오스크 모드라 창 단추가 없다. 여기서 내리고 끈다 */}
        <section className="d02-panel d02-paper d02-app">
          <div className="d02-list__head">
            <h2>
              앱 창{' '}
              <span className={`d02-kiosk${status?.kioskMode ? ' is-on' : ''}`}>
                키오스크 모드 {status ? (status.kioskMode ? '켜짐' : '꺼짐') : '—'}
              </span>
            </h2>
            <div className="d02-actions">
              {/* 키오스크 모드 켜기 · 끄기 (2026-12-10 사용자 "키오스크 모드도 버튼으로") — 바로 적용 · 다음 실행에도 남는다 */}
              <button
                type="button"
                className={status?.kioskMode ? undefined : 'd02-primary'}
                disabled={busy || !status || status.kioskForced}
                onClick={() =>
                  void run('키오스크 모드', async () => {
                    const on = !status?.kioskMode
                    await window.api.admin.setKioskMode(on)
                    return on ? '키오스크 모드를 켰어요 — 화면 전체로 떠요' : '키오스크 모드를 껐어요 — 보통 창이에요 (작업 표시줄 · 창 단추가 보여요)'
                  })
                }
              >
                {status?.kioskMode ? '키오스크 모드 끄기' : '키오스크 모드 켜기'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run('최소화', async () => {
                  await window.api.admin.minimize()
                  return '창을 내렸어요 — 작업 표시줄에서 다시 올리면 키오스크 화면으로 돌아가요'
                })}
              >
                최소화
              </button>
              {/* 한 번 누르면 "정말 끌까요?"로 바뀌고, 4초 안에 한 번 더 눌러야 끈다 */}
              <button
                type="button"
                className={quitArmed ? 'd02-danger' : undefined}
                disabled={busy}
                onClick={() => {
                  if (!quitArmed) {
                    setQuitArmed(true)
                    return
                  }
                  setQuitArmed(false)
                  void run('앱 종료', async () => {
                    await window.api.admin.quit()
                    return '앱을 끄는 중이에요…'
                  })
                }}
              >
                {quitArmed ? '정말 끌까요?' : '앱 종료'}
              </button>
            </div>
          </div>
          <p className="d02-help">
            {status?.kioskForced
              ? '키오스크 모드가 MDV_KIOSK 환경변수로 정해져 있어 여기서 바꿀 수 없어요 · '
              : '키오스크 모드는 화면 전체 · 창 단추 없음이에요. 바꾸면 바로 적용되고 다음에 켤 때도 그대로예요 · '}
            [최소화]는 바탕화면을 볼 때 — 작업 표시줄에서 다시 올리면 원래 창으로 돌아가요 · [앱 종료]는 한 번 더 눌러야 꺼져요
          </p>
        </section>

        <section className="d02-panel d02-list">
          <div className="d02-list__head">
            <h2>
              보관 목록 <small>{items.length}개 · 못 보낸 것 {failed}개</small>
            </h2>
            <div className="d02-actions">
              <button
                type="button"
                className="d02-primary"
                disabled={busy || failed === 0}
                onClick={() =>
                  void run('다시 보내기', async () => {
                    const r = await window.api.admin.resendNow()
                    const skipped = r.otherServer ? ` · 다른 서버(가짜/진짜)의 것 ${r.otherServer}개는 건너뜀` : ''
                    return (r.tried === 0 ? '다시 보낼 것이 없어요' : `${r.tried}개 중 ${r.sent}개 보냈어요 · ${r.failed}개 실패`) + skipped
                  })
                }
              >
                지금 다시 보내기
              </button>
              {confirmDelete ? (
                <>
                  <button
                    type="button"
                    className="d02-danger"
                    disabled={busy}
                    onClick={() => {
                      setConfirmDelete(false)
                      void run('모두 지우기', async () => `보관 회차 ${await window.api.admin.deleteAll()}개를 지웠어요`)
                    }}
                  >
                    정말 지우기
                  </button>
                  <button type="button" onClick={() => setConfirmDelete(false)}>
                    취소
                  </button>
                </>
              ) : (
                <button type="button" disabled={busy || items.length === 0} onClick={() => setConfirmDelete(true)}>
                  지금 모두 지우기
                </button>
              )}
            </div>
          </div>
          {items.length === 0 ? (
            <p className="d02-help">보관 중인 회차가 없어요</p>
          ) : (
            <table className="d02-table">
              <thead>
                <tr>
                  <th>남긴 때</th>
                  <th>직업</th>
                  <th>연령</th>
                  <th>분석</th>
                  <th>전송</th>
                  <th>시도</th>
                  <th>이메일</th>
                  <th>지울 때</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.sessionId} title={i.sessionId}>
                    <td>{when(i.savedAt)}</td>
                    <td>{jobLabel(i.job)}</td>
                    <td>{ageGroupLabel(i.ageGroup)}</td>
                    <td>{i.analysis === 'done' ? '됨' : <span className="d02-bad">실패</span>}</td>
                    <td className={i.send === 'failed' ? 'd02-bad' : undefined}>
                      {SEND_LABEL[i.send]}
                      {i.inPastFolder && ' (다른 폴더)'}
                    </td>
                    <td>{i.attempts}</td>
                    <td>{i.emailMasked ?? '—'}</td>
                    <td>{when(i.expiresAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </Screen>
  )
}
