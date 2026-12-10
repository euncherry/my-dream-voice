/**
 * components/IdleGuard.tsx — M-01 [무조작 안내] (2026-12-10 사용자 확정 · PAGE_SPEC M-01 · SPEC 12-10 변경 요약)
 *
 * P-01 ~ P-04에서 손님이 아무것도 누르지 않으면 처음 화면(P-00)으로 돌려보낸다.
 *   - 화면마다 시간이 다르다 (IDLE_RULES). 화면에 들어온 때부터 센다 — 화면 안에서 눌러도 다시 세지 않는다(같은 날 바꿈).
 *     P-02a(이메일 입력)만 누르거나 키를 치면 처음부터 다시 센다. 화면이 바뀌면 처음부터.
 *   - 팝업을 띄우는 화면(P-02a 빼고)은 헤더 오른쪽([← 뒤로]와 같은 줄)에 남은 초를 늘 보여 준다 (2026-12-10 사용자 "뒤로랑 같은 라인 헤더 오른쪽에 카운트다운").
 *     누를 수 없는 표시라 손가락은 뒤 화면으로 그대로 간다.
 *   - 남은 시간이 10초가 되면 화면 전체를 덮는 팝업(숫자 10 → 1 · [계속하기]) — 어디를 눌러도 닫히고 다시 센다.
 *     팝업이 손가락을 다 받으므로 뒤 화면의 버튼은 눌리지 않는다. P-02a(이메일 입력)에는 팝업이 없다.
 *   - 0이 되면 회차를 정리하고(endSession — 중간에 그만둔 회차라 폴더째 지운다) P-00으로 간 뒤 "처음 화면으로 돌아갈게요".
 *   - 음성 경고 · 재촉은 하지 않는다 (사용자 2026-12-10 — 처음엔 음성으로 하려다 팝업으로 바꿈).
 *
 * P-00 · P-05 이후는 세지 않는다 (P-05부터는 화면이 저절로 넘어간다). 관리자 화면(D-01 · D-02)은 각자 따로 센다.
 * 팝업 문구는 임시 (시안 없음 — P-01 확인 창 꼴을 따랐다).
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { narrate } from '../audio/narration'
import { useSession, type ScreenId } from '../store/session'
import { Stage } from './Stage'
import '../styles/idle.css'

type IdleRule = {
  /** 아무것도 안 누른 채 이만큼(초) 지나면 처음 화면으로 */
  limitSec: number
  /** 마지막 WARN_SEC초에 팝업을 띄우나 (P-02a는 띄우지 않는다) */
  warn: boolean
  /**
   * 누르거나 키를 치면 처음부터 다시 세나 — P-02a(이메일 입력)만.
   * 나머지 화면은 화면에 들어온 때부터 그대로 센다 — 눌러도 다시 40초로 돌아가지 않는다 (2026-12-10 사용자 "클릭하면 다시 40초로 돌아가는 거 없애자").
   * 시간을 다시 채우는 길은 마지막 10초 팝업의 [계속하기]뿐이다
   */
  resetOnInput: boolean
}

/** 화면마다 시간 (2026-12-10 사용자 — 동의는 "보통 안 읽으니까" 60초) */
export const IDLE_RULES: Partial<Record<ScreenId, IdleRule>> = {
  'P-01': { limitSec: 40, warn: true, resetOnInput: false },
  'P-02': { limitSec: 60, warn: true, resetOnInput: false },
  'P-02a': { limitSec: 60, warn: false, resetOnInput: true },
  'P-03': { limitSec: 40, warn: true, resetOnInput: false },
  'P-04': { limitSec: 40, warn: true, resetOnInput: false },
}

/** 팝업을 띄우는 남은 시간 (초) */
export const WARN_SEC = 10

const TICK_MS = 200

export function IdleGuard(): ReactNode {
  const screen = useSession((s) => s.screen)
  const endSession = useSession((s) => s.endSession)
  const rule = IDLE_RULES[screen]

  /** 팝업에 보이는 남은 초 (팝업이 없으면 null) */
  const [left, setLeft] = useState<number | null>(null)
  /** 헤더 카운트다운의 남은 초 (올림) */
  const [remainSec, setRemainSec] = useState<number>(rule?.limitSec ?? 0)
  const lastInputAt = useRef(performance.now())
  const popupOpen = useRef(false)
  popupOpen.current = left !== null

  useEffect(() => {
    // 화면이 바뀌면 처음부터 센다
    lastInputAt.current = performance.now()
    setLeft(null)
    if (!rule) return
    setRemainSec(rule.limitSec)

    let leaving = false
    const touched = (): void => {
      // 팝업이 떠 있을 때는 팝업의 onClick이 닫는다 — 여기서 먼저 닫으면 손을 뗄 때 뒤 화면 버튼이 눌릴 수 있다
      if (popupOpen.current || !rule.resetOnInput) return
      lastInputAt.current = performance.now()
    }
    window.addEventListener('pointerdown', touched, true)
    window.addEventListener('keydown', touched, true)

    const timer = window.setInterval(() => {
      if (leaving) return
      const remain = rule.limitSec - (performance.now() - lastInputAt.current) / 1000
      if (remain <= 0) {
        leaving = true
        setLeft(null)
        console.info(`[idle] ${screen} — ${rule.limitSec}초 동안 입력 없음 → 처음 화면`)
        void endSession()
          .catch((e: unknown) => console.error('[idle] 회차 정리 실패', e))
          .finally(() => narrate('common-idle-reset'))
        return
      }
      setRemainSec(Math.ceil(remain))
      const next = rule.warn && remain <= WARN_SEC ? Math.ceil(remain) : null
      setLeft((prev) => (prev === next ? prev : next))
    }, TICK_MS)

    return () => {
      window.clearInterval(timer)
      window.removeEventListener('pointerdown', touched, true)
      window.removeEventListener('keydown', touched, true)
    }
  }, [screen, rule, endSession])

  if (!rule) return null

  const keepGoing = (): void => {
    lastInputAt.current = performance.now()
    setRemainSec(rule.limitSec)
    setLeft(null)
  }

  return (
    <>
      {rule.warn && <IdleClock remainSec={remainSec} />}
      {left !== null && <IdlePopup left={left} onKeepGoing={keepGoing} />}
    </>
  )
}

/**
 * 헤더 오른쪽 카운트다운 — [← 뒤로]와 같은 줄. 누를 수 없다.
 * 모양은 [← 뒤로]와 같은 흰 알약, 크기는 더 크게 (2026-12-10 사용자 — 남색 알약도 해 봤다가 "디자인은 이걸로(흰 알약) · 크기는 지금 유지").
 * 숫자가 전체 시간(40초 · 60초)부터 줄어들고, 앞 고리는 1초마다 한 바퀴 차오른다 — 초가 넘어갈 때마다 다시 시작
 * (같은 날 "40초 기준으로 0초까지 떨어지게 · 앞에 원 말고 · 다시 1초마다 원 차는 걸로")
 */
function IdleClock({ remainSec }: { remainSec: number }): ReactNode {
  const urgent = remainSec <= WARN_SEC
  return (
    <div className="idle-clock-layer" aria-hidden="true">
      <Stage className="idle-stage">
        <div className={`idle-clock${urgent ? ' idle-clock--urgent' : ''}`}>
          <svg className="idle-clock__ring" viewBox="0 0 48 48">
            <circle className="idle-clock__track" cx="24" cy="24" r="19" />
            {/* key가 바뀌면(초가 넘어가면) 새로 그려져 차오르는 움직임이 처음부터 다시 돈다 */}
            <circle key={remainSec} className="idle-clock__bar" cx="24" cy="24" r="19" />
          </svg>
          <span className="idle-clock__num">{remainSec}</span>
          <span className="idle-clock__unit">초</span>
        </div>
      </Stage>
    </div>
  )
}

/** 마지막 10초 팝업 — 화면 전체를 덮는다 · 어디를 눌러도 닫힌다 */
function IdlePopup({ left, onKeepGoing }: { left: number; onKeepGoing: () => void }): ReactNode {
  return (
    <div className="idle-layer" role="alertdialog" aria-modal="true" aria-label="곧 처음 화면으로 돌아가요" onClick={onKeepGoing}>
      <Stage className="idle-stage">
        <div className="idle-scrim">
          <div className="idle-card">
            <div className="idle-count" aria-live="assertive">
              <svg className="idle-count__ring" viewBox="0 0 200 200" aria-hidden="true">
                <circle className="idle-count__track" cx="100" cy="100" r="88" />
                <circle className="idle-count__bar" cx="100" cy="100" r="88" style={{ animationDuration: `${WARN_SEC}s` }} />
              </svg>
              <span key={left} className="idle-count__num">
                {left}
              </span>
            </div>
            <strong className="idle-card__title">곧 처음 화면으로 돌아가요</strong>
            <p className="idle-card__body">계속하려면 화면을 눌러 주세요</p>
            <button type="button" className="idle-pill">
              계속하기
            </button>
          </div>
        </div>
      </Stage>
    </div>
  )
}
