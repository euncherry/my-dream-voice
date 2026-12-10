/**
 * P-00 [대기] — 타이틀 화면 겸용 (별도 타이틀 화면 없음) · 🎨 디자인 입힘 (2026-11-21)
 *
 * 근거: PAGE_SPEC §3 P-00 · 디자인 시안(타이틀 화면 1920×1080)
 * 액션: [시작하기] 또는 화면 아무 곳이나 터치 → 세션 시작 → P-01[모드 선택]
 * 데이터: 세션 초기화 — 이전 세션의 남은 데이터를 지우고 새 세션 폴더를 받는다 (스토어 beginSession)
 *
 * 그림은 assets/ 에 있다 — 배경(bg/sky) · 제목(brand/title-ko · logo-en) · 캐릭터 2명 · 별 2개.
 * 배치는 1920×1080 좌표 그대로다 (components/Stage.tsx가 창 크기에 맞춰 통째로 줄인다) — 값은 styles/p00.css.
 *
 * 컨셉 문구 "꿈을 찍고, 목소리를 담아요"는 디자인 시안의 문구다 (v1 문구는 추천 직업이 빠지면서 폐기).
 * 어트랙트 영상은 없다 — 캐릭터 · 별이 천천히 떠 있는 움직임만 넣었다 (멈춘 화면은 고장으로 보이므로 · PAGE_SPEC §2-5).
 *
 * 하루 인쇄 한도 (2026-12-08 · SPEC 12-08 마감 안내) — 오늘 손님 네컷 인쇄가 한도에 닿으면 줄 선 사람이 미리 알게
 *   [시작하기] 오른쪽 위 모서리에 "오늘 인쇄 마감" 도장 스티커를 붙이고, 화면 맨 아래에 안내 띠를 깐다 ("화면 어디든 터치해 주세요"는 숨김).
 *   모양은 2026-12-09 사용자 시안 "B+C" (도장 그림 assets/deco/stamp-print-closed.webp · 값은 styles/p00.css).
 *   화면이 열릴 때와 1분마다 메인에 묻는다 (자정이 지나면 대기 중에도 사라진다). 묻기가 실패하면 띄우지 않는다.
 */

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { DevStrip, Screen } from '../components/Screen'
import { Stage } from '../components/Stage'
import { narrate, sfx, stopNarration } from '../audio/narration'
import { useSession } from '../store/session'
import skyUrl from '../assets/bg/sky.webp'
import logoEnUrl from '../assets/brand/logo-en.png'
import titleKoUrl from '../assets/brand/title-ko.png'
import policeBoyUrl from '../assets/characters/police-boy.webp'
import astronautGirlUrl from '../assets/characters/astronaut-girl.webp'
import starCoralUrl from '../assets/deco/star-coral.png'
import starYellowUrl from '../assets/deco/star-yellow.png'
import stampUrl from '../assets/deco/stamp-print-closed.webp'
import '../styles/p00.css'

/** 누를 때 찌그러지는 비율 (가로 · 세로) — styles/p00.css `.p00-start.is-pressed`와 같은 값 */
const PRESS_X = 1.05
const PRESS_Y = 0.9
/** 놓은 뒤 출렁임 전체 길이 */
const BOUNCE_MS = 650
/** 다음 화면으로 넘어가기 전 최소한 기다리는 시간 — 크게 한 번 튀어 오르고 돌아오는 데까지 */
const BOUNCE_WAIT_MS = 420

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** 손님이 없을 때 안내 음성을 되풀이하는 간격 — 60~90초 사이 */
const IDLE_VOICE_MIN_MS = 60_000
const IDLE_VOICE_MAX_MS = 90_000
/** 화면에 들어와 첫 안내가 나오기까지 */
const IDLE_VOICE_FIRST_MS = 5_000

/** 하루 인쇄 한도를 다시 묻는 간격 — 대기 화면은 오래 떠 있으므로 (자정 · 다른 회차 인쇄) */
const DAILY_POLL_MS = 60_000

/** 마감 안내 문구 (2026-12-09 시안) — 도장 글자는 그림 안에 있다 */
const LIMIT_COPY = {
  notice: '오늘 사진 인쇄는 마감되었어요',
  noticeSub: '사진은 메일로 받아요',
  stampAlt: '오늘 인쇄 마감',
} as const

/** 안내 띠의 잠자는 프린터 (시안 그대로) */
function SleepingPrinter(): ReactNode {
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" overflow="visible" aria-hidden="true">
      <defs>
        <linearGradient id="p00-printer-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f2f7ff" />
          <stop offset="1" stopColor="#bfd3f3" />
        </linearGradient>
      </defs>
      <rect x="19" y="7" width="26" height="17" rx="3" fill="#fff" stroke="#8aa6d8" strokeWidth="3" />
      <rect x="6" y="21" width="52" height="27" rx="10" fill="url(#p00-printer-grad)" stroke="#6f8fc8" strokeWidth="3" />
      <path d="M20 33q3 3 6 0M38 33q3 3 6 0" fill="none" stroke="#16285a" strokeWidth="2.6" strokeLinecap="round" />
      <rect x="19" y="42" width="26" height="14" rx="3" fill="#fff" stroke="#8aa6d8" strokeWidth="3" />
      <text x="50" y="14" fontFamily="system-ui,sans-serif" fontSize="13" fontWeight="800" fill="#f5a800">z</text>
      <text x="57" y="6" fontFamily="system-ui,sans-serif" fontSize="9" fontWeight="800" fill="#f5a800">z</text>
    </svg>
  )
}

/** 오늘 손님 네컷 인쇄가 한도에 닿았나 — 묻기 전 · 실패면 false */
function useDailyLimitReached(): boolean {
  const [reached, setReached] = useState(false)
  useEffect(() => {
    let cancelled = false
    const read = (): void => {
      window.api.print
        .daily()
        .then((daily) => {
          if (!cancelled) setReached(daily.reached)
        })
        .catch(() => undefined)
    }
    read()
    const timer = setInterval(read, DAILY_POLL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [])
  return reached
}

/**
 * D-02 [관리자] 들어가기 (2026-12-02 · PAGE_SPEC P-00 · D-02) — 왼쪽 위 모서리를 ADMIN_WINDOW_MS 안에 ADMIN_TAPS번.
 * 손님 눈에는 아무것도 없는 자리다. 이 자리를 누른 것은 [시작하기]로 넘어가지 않는다 (아이가 우연히 눌러도 그대로 대기).
 * 들어가면 비밀번호 창부터 — 비밀번호 확인은 메인이 한다.
 */
const ADMIN_TAPS = 3
const ADMIN_WINDOW_MS = 1_500

function AdminCorner(): ReactNode {
  const goto = useSession((s) => s.goto)
  const taps = useRef<number[]>([])

  function tap(e: ReactMouseEvent): void {
    e.stopPropagation() // 바깥 터치 영역(start)으로 올라가지 않게
    const now = performance.now()
    taps.current = [...taps.current.filter((t) => now - t < ADMIN_WINDOW_MS), now]
    if (taps.current.length >= ADMIN_TAPS) {
      taps.current = []
      goto('D-02')
    }
  }

  return (
    <div
      className="p00-admin-corner"
      aria-hidden="true"
      onClick={tap}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
    />
  )
}

export function P00Attract(): ReactNode {
  const beginSession = useSession((s) => s.beginSession)
  const next = useSession((s) => s.next)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // busy 상태는 다음 렌더에야 바뀐다 — 연달아 들어오는 터치는 ref로 바로 막는다
  const startingRef = useRef(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const limitReached = useDailyLimitReached()

  // 마감 여부는 타이머가 도는 동안 바뀐다 — 재생할 때 최신 값을 읽도록 ref로 둔다
  const limitRef = useRef(false)
  limitRef.current = limitReached

  // 들어오고 5초 뒤 첫 안내, 그 뒤 60~90초마다 안내 음성 (마이 드림 보이스! / 꿈을 찍고… / 화면을 눌러 보세요!)
  // 하루 인쇄 한도에 닿은 날은 마감 안내로 바꾼다 (마이 드림 보이스! / 오늘 준비한 사진이 다 떨어졌어요 / 그래도 목소리 분석을…)
  useEffect(() => {
    let timer: number
    const arm = (first = false): void => {
      const ms = first ? IDLE_VOICE_FIRST_MS : IDLE_VOICE_MIN_MS + Math.random() * (IDLE_VOICE_MAX_MS - IDLE_VOICE_MIN_MS)
      timer = window.setTimeout(() => {
        if (!startingRef.current) {
          if (limitRef.current) narrate('p00-idle-1', 'p00-idle-limit-1', 'p00-idle-limit-2')
          else narrate('p00-idle-1', 'p00-idle-2', 'p00-idle-3')
        }
        arm()
      }, ms)
    }
    arm(true)
    return () => window.clearTimeout(timer)
  }, [])

  async function start(): Promise<void> {
    if (startingRef.current) return
    startingRef.current = true
    stopNarration() // 대기 안내가 나오던 중이면 끊는다
    sfx('press-next') // 누름음 ("시작해요!" 음성은 바로 넘어가서 뺐다)
    setBusy(true)
    setError(null)
    try {
      // 이전 세션 정리 · 세션 폴더 발급은 메인이 한다 (스토어가 window.api로 요청)
      // 버튼이 띠용 튀어 오르는 걸 보고 넘어가도록 출렁임 앞부분만큼은 기다린다
      await Promise.all([beginSession(), wait(BOUNCE_WAIT_MS)])
      // 기다리는 사이 개발용 화면 이동(DevBar)으로 화면이 바뀌었으면 넘기지 않는다
      if (useSession.getState().screen === 'P-00') next()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      // 성공하면 화면이 바뀌어 이 컴포넌트는 사라진다 — 실패해서 남아 있을 때 다시 누를 수 있게 푼다
      startingRef.current = false
      setBusy(false)
    }
  }

  /** 누르는 동안 버튼이 눌린 모양 — 화면 어디를 눌러도 [시작하기]가 반응한다 (터치 영역이 화면 전체라서) */
  function press(): void {
    if (startingRef.current) return
    buttonRef.current?.classList.add('is-pressed')
  }

  /** 놓으면 마시멜로처럼 출렁이며 제자리로 — 늘어났다 줄었다를 점점 작게 되풀이한다 */
  function release(): void {
    const el = buttonRef.current
    if (!el?.classList.contains('is-pressed')) return
    el.classList.remove('is-pressed')
    const dx = PRESS_X - 1
    const dy = 1 - PRESS_Y
    el.animate(
      [
        { transform: `translateY(3px) scale(${PRESS_X}, ${PRESS_Y})` },
        { transform: `translateY(-8px) scale(${1 - dx * 0.7}, ${1 + dy * 0.7})` },
        { transform: `translateY(0) scale(${1 + dx * 0.35}, ${1 - dy * 0.35})` },
        { transform: `translateY(-2px) scale(${1 - dx * 0.15}, ${1 + dy * 0.15})` },
        { transform: 'translateY(0) scale(1, 1)' },
      ],
      { duration: BOUNCE_MS, easing: 'ease-out' },
    )
  }

  return (
    <Screen id="P-00" designed>
      {/* 터치 영역 — 화면 어디를 눌러도 클릭이 여기로 올라와 start()가 한 번 불린다 */}
      <div
        className="p00"
        onClick={() => void start()}
        onPointerDown={press}
        onPointerUp={release}
        onPointerLeave={release}
        onPointerCancel={release}
      >
        <Stage background={skyUrl}>
          <img className="p00-logo-en" src={logoEnUrl} alt="MY DREAM VOICE" draggable={false} />

          <img className="p00-star p00-star--coral" src={starCoralUrl} alt="" draggable={false} />
          <img className="p00-star p00-star--yellow" src={starYellowUrl} alt="" draggable={false} />

          <img className="p00-char p00-char--police" src={policeBoyUrl} alt="" draggable={false} />
          <img
            className="p00-char p00-char--astronaut"
            src={astronautGirlUrl}
            alt=""
            draggable={false}
          />

          <h1 className="p00-title">
            <img src={titleKoUrl} alt="마이 드림 보이스" draggable={false} />
          </h1>

          <p className="p00-tagline">꿈을 찍고, 목소리를 담아요</p>

          {/* 핸들러를 따로 달지 않는다 — 누르면 클릭이 바깥 터치 영역으로 올라간다 (두 번 불리지 않게) */}
          <button type="button" className="p00-start" disabled={busy} ref={buttonRef}>
            <span className="p00-start__label">시작하기</span>
            <span className="p00-start__arrow" aria-hidden="true">
              <svg viewBox="0 0 48 48" width="100%" height="100%">
                <path
                  d="M11 24h25M26 13l11 11-11 11"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="6.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          </button>

          {limitReached ? (
            <>
              {/* [시작하기] 오른쪽 위 모서리의 도장 스티커 — 빛 · 고리는 도장 뒤에서 번진다 */}
              <span className="p00-stamp" role="img" aria-label={LIMIT_COPY.stampAlt}>
                <span className="p00-stamp__glow" />
                <span className="p00-stamp__ripple" />
                <span className="p00-stamp__ripple p00-stamp__ripple--late" />
                <span className="p00-stamp__body">
                  <span className="p00-stamp__ring" />
                  <span className="p00-stamp__back" />
                  <img src={stampUrl} alt="" draggable={false} />
                </span>
              </span>
              {/* 화면 맨 아래 전체 폭 안내 띠 */}
              <p className="p00-limit" role="status">
                <span className="p00-limit__icon">
                  <SleepingPrinter />
                </span>
                <span>{LIMIT_COPY.notice}</span>
                <span className="p00-limit__dot" aria-hidden="true" />
                <span className="p00-limit__mail">{LIMIT_COPY.noticeSub}</span>
              </p>
            </>
          ) : (
            <p className="p00-hint">화면 어디든 터치해 주세요</p>
          )}
        </Stage>

        {error && (
          <div className="p00-dev">
            <DevStrip label="세션 시작 실패">{error}</DevStrip>
          </div>
        )}

        <AdminCorner />
      </div>
    </Screen>
  )
}
