/**
 * P-01 [모드 선택] — 네컷만 찍을지, 목소리 리포트까지 받을지 · 🎨 디자인 입힘 (2026-11-22)
 *
 * 근거: PAGE_SPEC §3 P-01 · V2_PLAN §3 · SPEC §10 (A모드 안내 — T-7) · 디자인 시안(모드 선택 화면)
 * 쓰기: session.mode = 'A' | 'B'
 * 액션: A 카드 → P-04[직업 선택] (동의 화면 없음) / B 카드 → P-02[동의] / [뒤로] → P-00[대기]
 *       다음 화면은 스토어의 nextScreen()이 정한다 — 여기서 화면 번호를 고르지 않는다.
 *
 * 카드 한 장이 통째로 버튼이다 — 그림 · 이름 · [선택하기] 어디를 눌러도 그 모드로 간다.
 *   ([선택하기]는 "누르는 곳"임을 보여 주는 모양이다. 버튼 안에 버튼을 또 두지 않는다.)
 *
 * 그림은 assets/ 에 있다 — 배경(bg/sky) · 로고(brand/logo-en) · 캐릭터 2명(카메라 든 기장 = A · 마이크 든 우주인 = B) · 별.
 * 캐릭터 뒤의 색 덩어리는 그림 파일이 아니라 코드로 그린다 (components/Blob.tsx).
 * 배치는 1920×1080 좌표 그대로다 (components/Stage.tsx) — 값은 styles/p01.css.
 *
 * 움직이는 것은 별 네 개뿐이다 (2026-11-22 지정 — 별만 · 잔잔하게). 저마다 다른 박자로 조금씩 떠다니고,
 *   7.2초에 한 번씩 돌아가며 별 옆에 반짝이가 잠깐 나타났다 사라진다 (강조는 이것뿐 — 별은 커지지 않는다).
 *   캐릭터 · 카드 · 버튼은 멈춰 있다.
 *   정한 과정: 폭을 2배쯤 키운 "더 화려하게"는 너무 둥실거려서 되돌렸고, 별이 한 번씩 커지는 것도 뺐다 — 다시 넣지 않는다.
 *   멈춘 화면은 고장으로 보이므로(PAGE_SPEC §2-5) 움직임을 아예 없애지는 않는다.
 *
 * 카드 글자는 이름과 한 줄 설명뿐이다 (2026-11-22 지정 — 카드를 가볍게).
 *   이름은 A "네컷 사진 찍기" · B "목소리도 분석받기" — 앞 낱말("네컷 사진" · "목소리도 분석")은 강조색(산호색)으로 쓴다.
 *   한 줄 설명은 A "직업을 고르고 네컷 사진을 찍어요." · B "사진도 찍고, 목소리 리포트도 받아요." (2026-11-22 지정).
 *   전에 있던 두 가지를 화면에서 뺐다 —
 *     · A 안내("사진과 촬영 영상은 이 기기에서만 쓰고 체험이 끝나면 지워요 · 보호자와 함께 이용해 주세요")
 *     · B의 받는 방법("보호자 메일로 목소리 리포트 (카카오 로그인 또는 이메일 입력)")
 * 하루 인쇄 한도 (2026-12-08 · SPEC 12-08 마감 안내) — 오늘 손님 네컷 인쇄가 한도(기본 50장 — 2026-12-10 · D-02)에 닿으면
 *   A 카드를 빼고 B 카드를 왼쪽(A 자리)에, 오른쪽에는 반투명 "오늘 인쇄는 끝났어요" 안내 카드를 둔다 · 제목은 "목소리 체험을 시작할까요?" · B 이름은 "목소리 분석받기"("도"를 뺌)
 *   (2026-12-09 사용자 시안 — 예전 1안: 제목이 마감 안내 · 노란 띠 · "메일로 받기" 배지).
 *   B 카드를 누르면 확인 창 — [처음으로] → P-00 / [메일로 받을게요] → P-02. 문구는 아래 LIMIT_COPY.
 * ⚠️ A는 동의 화면을 거치지 않는다 — A 안내를 뺀 지금은 A모드에 고지가 어디에도 없다.
 *    고지가 필요한지 · 필요하면 어디에 둘지는 법무 확인 (SPEC §10-3 · T-7). B는 P-02[동의] · P-02a[보호자 연결]에서 안내한다.
 */

import { useEffect, useState, type ReactNode } from 'react'
import { narrate, sfx, useStopNarrationOnLeave } from '../audio/narration'
import type { KioskMode } from '@shared/types'
import { BackButton } from '../components/BackButton'
import { Blob } from '../components/Blob'
import { Screen } from '../components/Screen'
import { Stage } from '../components/Stage'
import { justChangedScreen, useSession } from '../store/session'
import skyUrl from '../assets/bg/sky.webp'
import logoEnUrl from '../assets/brand/logo-en.png'
import pilotCameraUrl from '../assets/characters/pilot-camera.webp'
import astronautMicUrl from '../assets/characters/astronaut-mic.webp'
import starCoralUrl from '../assets/deco/star-coral.png'
import starYellowUrl from '../assets/deco/star-yellow.png'
import warningUrl from '../assets/deco/warning.webp'
import paperPlaneUrl from '../assets/deco/paper-plane.webp'
import pinkCloudLeftUrl from '../assets/deco/pink-cloud-left.webp'
import pinkCloudCenterUrl from '../assets/deco/pink-cloud-center.webp'
import pinkCloudRightUrl from '../assets/deco/pink-cloud-right.webp'
import '../styles/p01.css'

interface ModeCard {
  mode: KioskMode
  /** 카드 이름 (PAGE_SPEC P-01) — 강조할 앞 낱말(em) + 나머지(rest). 이어 붙이면 이름 전체다 */
  name: { em: string; rest: string }
  /** 한 줄 설명 */
  desc: string
  /** 카드 그림 — 캐릭터 */
  art: string
}

const MODE_CARDS: ModeCard[] = [
  {
    mode: 'A',
    name: { em: '네컷 사진', rest: ' 찍기' },
    desc: '직업을 고르고 네컷 사진을 찍어요.',
    art: pilotCameraUrl,
  },
  {
    mode: 'B',
    name: { em: '목소리도 분석', rest: '받기' },
    desc: '사진도 찍고, 목소리 리포트도 받아요.',
    art: astronautMicUrl,
  },
]

/**
 * 별 하나 — 떠다니는 상자 안에 별 그림과 반짝이 두 개가 들어 있다.
 * 상자가 조금씩 떠다니고(위아래 · 좌우 · 기울기), 차례가 오면 별 옆에 반짝이가 잠깐 나타났다 사라진다 (별 그림은 커지지 않는다).
 * 자리 · 크기 · 박자는 className으로 받는다 (styles/p01.css). 꾸밈이라 터치는 받지 않는다.
 */
function Star({ className, src }: { className: string; src: string }): ReactNode {
  return (
    <span className={`p01-starbox ${className}`} aria-hidden="true">
      <img className="p01-starbox__img" src={src} alt="" draggable={false} />
      <i className="p01-starbox__spark p01-starbox__spark--1" />
      <i className="p01-starbox__spark p01-starbox__spark--2" />
    </span>
  )
}

/**
 * 하루 인쇄 한도 (2026-12-08 · SPEC 12-08) — 오늘 손님 네컷 인쇄가 한도에 닿으면 A를 뺀다.
 * A는 이메일을 받지 않아 사진을 보낼 길이 없고, B는 사진을 메일로 받는다.
 * 묻기 전 · 묻기가 실패하면 막지 않는다 (평소 화면). 숫자는 화면에 보이지 않는다.
 * 문구 · 모양은 2026-12-09 사용자 시안 (확인 창 문구는 그 전 그대로).
 */
const LIMIT_COPY = {
  title: '목소리 체험을 시작할까요?',
  /** A 카드가 없어 '목소리도'의 '도'를 뺀다 (2026-12-09 사용자) */
  bName: { em: '목소리 분석', rest: '받기' },
  bDesc: '직업 대사를 따라 말하고 네컷 사진을 찍어요.',
  /** 하루 한도를 '오늘 몫이 다 나갔다'로 말한다 · 두 줄 (2026-12-09 사용자 — 예전 '인쇄 마감 안내' · '오늘 인쇄는 끝났어요') */
  infoTitle: ['오늘 준비한 사진이', '다 떨어졌어요'],
  /** 끝났다는 말 뒤에 아이를 안심시키는 줄 (2026-12-09 사용자) */
  infoLine: '그래도 체험은 그대로 할 수 있어요!',
  /** 가운데 낱말만 강조색 — 이어 붙이면 한 문장이다 */
  infoMail: ['네컷 사진과 목소리 리포트는', '보호자님 ', '메일', '로 보내 드려요.'],
  /** 뒤 낱말 묶음에만 산호색 밑줄 — 이어 붙이면 한 문장이다 */
  confirmTitle: ['오늘 준비한 사진이 ', '다 떨어졌어요'],
  /** 둘째 줄의 "메일"만 강조색 — 이어 붙이면 한 문장이다 */
  confirmBody: ['네컷 사진과 목소리 리포트를', '보호자님 ', '메일', '로 보내 드려요'],
  /** 차례를 말하지 않는다 — 이메일은 동의(P-02) 다음 P-02a에서 넣는다 (2026-12-09 · 예전 '다음 화면에서 보호자님 이메일을 입력해요') */
  confirmNote: '보호자님 이메일 주소가 꼭 필요해요',
  confirmBack: '처음으로',
  confirmGo: '메일로 받을게요',
} as const

/** 종이비행기 + 지나온 점선 — 안내 카드 오른쪽 아래. 비행기는 그림(assets/deco/paper-plane.webp · 2026-12-09 사용자) · 점선은 코드로 */
function PaperPlane(): ReactNode {
  return (
    <span className="p01-info__plane" aria-hidden="true">
      <svg className="p01-info__trail" viewBox="0 0 220 70" focusable="false">
        <path d="M6 62q60-22 110-8t100-30" fill="none" stroke="#5a8ee0" strokeWidth="4" strokeDasharray="12 10" strokeLinecap="round" />
      </svg>
      <img className="p01-info__plane-img" src={paperPlaneUrl} alt="" draggable={false} />
    </span>
  )
}

export function P01ModeSelect(): ReactNode {
  const setMode = useSession((s) => s.setMode)
  const next = useSession((s) => s.next)
  const back = useSession((s) => s.back)
  /**
   * 오늘 인쇄 마감인가 — 메인에 물어 답이 오기 전에는 null이고, 그동안 제목 · 카드를 그리지 않는다
   * (2026-12-10 사용자 — 마감인데 보통 화면(카드 2장)이 잠깐 비쳤다가 "목소리 분석받기"로 바뀌어 잔상처럼 보였다).
   * 답은 IPC 한 번이라 금방 온다 — 묻기가 실패하거나 늦으면(1.5초) 막지 않고 보통 화면
   */
  const [limitState, setLimitState] = useState<boolean | null>(null)
  const limitReached = limitState === true
  /** 마감일 때 B 카드를 누르면 뜨는 확인 창 */
  const [confirmOpen, setConfirmOpen] = useState(false)

  // 화면 안내 — 화면을 떠나면 끊긴다
  useStopNarrationOnLeave()
  useEffect(() => {
    narrate('p01-enter')
  }, [])

  useEffect(() => {
    let cancelled = false
    const settle = (reached: boolean): void => {
      if (!cancelled) setLimitState((prev) => (prev === null ? reached : prev))
    }
    const late = window.setTimeout(() => settle(false), 1500)
    window.api.print
      .daily()
      .then((daily) => settle(daily.reached))
      .catch(() => settle(false))
    return () => {
      cancelled = true
      window.clearTimeout(late)
    }
  }, [])

  function pick(mode: KioskMode): void {
    // P-00은 화면 아무 곳이나 터치하면 넘어온다 — 연달아 두드린 터치가 이 화면의 카드에 들어가지 않게 한다
    if (justChangedScreen()) return
    if (limitReached) {
      // 마감 — A는 화면에 없다. B는 "인쇄되지 않아요"를 확인 창으로 한 번 더 알리고 들어간다
      if (mode === 'B') setConfirmOpen(true)
      return
    }
    go(mode)
  }

  function go(mode: KioskMode): void {
    sfx('press-next') // 카드 이름 음성 대신 누름음 (바로 넘어가서)
    setMode(mode)
    next() // A → P-04 · B → P-02
  }

  const cards = limitReached ? MODE_CARDS.filter((card) => card.mode === 'B') : MODE_CARDS

  return (
    <Screen id="P-01" designed>
      <div className={limitReached ? 'p01 p01--limit' : 'p01'}>
        <Stage background={skyUrl}>
          <img className="p01-logo" src={logoEnUrl} alt="MY DREAM VOICE" draggable={false} />

          <BackButton onClick={back} />

          <Star className="p01-star p01-star--yellow" src={starYellowUrl} />
          <Star className="p01-star p01-star--coral" src={starCoralUrl} />

          {limitState === null ? null : limitReached ? (
            <>
              <h1 className="p01-title">{LIMIT_COPY.title}</h1>
              {/* 인쇄 마감 안내 — 반투명 유리 카드 · 뒤에 분홍 구름이 비친다 (2026-12-09 시안). 누르는 곳이 아니다 */}
              <aside className="p01-info" aria-label={LIMIT_COPY.infoTitle.join(' ')}>
                <span className="p01-info__clouds" aria-hidden="true">
                  <img className="p01-info__cloud p01-info__cloud--left" src={pinkCloudLeftUrl} alt="" draggable={false} />
                  <img className="p01-info__cloud p01-info__cloud--center" src={pinkCloudCenterUrl} alt="" draggable={false} />
                  <img className="p01-info__cloud p01-info__cloud--right" src={pinkCloudRightUrl} alt="" draggable={false} />
                </span>
                <span className="p01-info__glass" aria-hidden="true" />
                <h2 className="p01-info__title">
                  <img className="p01-info__horn" src={warningUrl} alt="" draggable={false} />
                  <span>
                    {LIMIT_COPY.infoTitle[0]}
                    <br />
                    {LIMIT_COPY.infoTitle[1]}
                  </span>
                </h2>
                <i className="p01-info__rule" aria-hidden="true" />
                <p className="p01-info__line">{LIMIT_COPY.infoLine}</p>
                <p className="p01-info__line p01-info__line--mail">
                  {LIMIT_COPY.infoMail[0]}
                  <br />
                  {LIMIT_COPY.infoMail[1]}
                  <strong>{LIMIT_COPY.infoMail[2]}</strong>
                  {LIMIT_COPY.infoMail[3]}
                </p>
                <PaperPlane />
              </aside>
            </>
          ) : (
            <>
              <h1 className="p01-title">어떤 체험을 해볼까요?</h1>
              <p className="p01-sub">원하는 체험을 골라 주세요</p>
            </>
          )}

          {limitState !== null && cards.map((card) => {
            const desc = limitReached ? LIMIT_COPY.bDesc : card.desc
            const name = limitReached ? LIMIT_COPY.bName : card.name
            return (
              <button
                key={card.mode}
                type="button"
                className={`p01-card p01-card--${card.mode === 'A' ? 'a' : 'b'}`}
                onClick={() => pick(card.mode)}
              >
                {/* 그림 — 색 덩어리 위에 캐릭터. 캐릭터는 덩어리 아랫줄에서 잘리고 위로는 카드 밖까지 올라온다 */}
                <span className="p01-art" aria-hidden="true">
                  <Blob className="p01-art__blob" />
                  <Star className="p01-art__star" src={starYellowUrl} />
                  <span className="p01-art__clip">
                    <img className="p01-art__char" src={card.art} alt="" draggable={false} />
                  </span>
                </span>

                <span className="p01-card__name">
                  <em>{name.em}</em>
                  {name.rest}
                </span>
                <span className="p01-card__desc">{desc}</span>

                <span className="p01-go">
                  <span className="p01-go__label">선택하기</span>
                  <span className="p01-go__arrow" aria-hidden="true">
                    <svg viewBox="0 0 48 48" width="100%" height="100%" focusable="false">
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
                </span>
              </button>
            )
          })}

          {/* 마감 확인 창 — 보호자가 "인쇄 안 됨 · 메일로 받음"을 알고 들어오게 (SPEC 12-08 · 2026-12-09 안내 카드에 맞춰 다듬음 — 위에 걸쳐 떠 있는 경고 표지 · 제목 아래 산호 밑줄 · 분홍 구름) */}
          {confirmOpen && (
            <div className="p01-scrim" role="dialog" aria-modal="true" aria-label={LIMIT_COPY.confirmTitle.join('')}>
              <div className="p01-confirm">
                {/* 창 아래 모서리에 비치는 분홍 구름 — 안내 카드와 같은 그림 */}
                <span className="p01-confirm__clouds" aria-hidden="true">
                  <img className="p01-confirm__cloud p01-confirm__cloud--left" src={pinkCloudLeftUrl} alt="" draggable={false} />
                  <img className="p01-confirm__cloud p01-confirm__cloud--right" src={pinkCloudRightUrl} alt="" draggable={false} />
                </span>
                {/* 위 가장자리에 걸쳐 떠 있는 경고 표지 (안내 카드와 같은 그림 · 2026-12-09 사용자 — 예전: 하늘색 동그라미 + 봉투 + 종이비행기) */}
                <img className="p01-confirm__warn" src={warningUrl} alt="" draggable={false} />
                <strong className="p01-confirm__title">
                  {LIMIT_COPY.confirmTitle[0]}
                  <span className="p01-confirm__under">{LIMIT_COPY.confirmTitle[1]}</span>
                </strong>
                <p className="p01-confirm__body">
                  {LIMIT_COPY.confirmBody[0]}
                  <br />
                  {LIMIT_COPY.confirmBody[1]}
                  <strong>{LIMIT_COPY.confirmBody[2]}</strong>
                  {LIMIT_COPY.confirmBody[3]}
                </p>
                <p className="p01-confirm__note">
                  <span className="p01-confirm__at" aria-hidden="true">@</span>
                  {LIMIT_COPY.confirmNote}
                </p>
                <div className="p01-confirm__actions">
                  <button type="button" className="p01-pill" onClick={back}>
                    {LIMIT_COPY.confirmBack}
                  </button>
                  <button type="button" className="p01-pill p01-pill--blue" onClick={() => go('B')}>
                    {LIMIT_COPY.confirmGo}
                  </button>
                </div>
              </div>
            </div>
          )}
        </Stage>
      </div>
    </Screen>
  )
}
