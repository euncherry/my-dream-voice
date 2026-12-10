/**
 * P-02 [동의] — B모드 전용 · 읽는 사람은 보호자 · 🎨 디자인 입힘 (2026-11-22)
 *
 * 근거: PAGE_SPEC §3 P-02 · SPEC §10 (T-7 설계안) · 디자인 시안(동의 화면)
 * 쓰기: session.consents · session.consentAt — 세 항목을 모두 체크하고 [시작]을 눌렀을 때만
 * 액션: 모두 체크 + [시작] → P-02a[보호자 연결]
 *       덜 체크 + [시작] → 안내 + 빠진 항목 강조 (화면 유지)
 *       [뒤로] → P-01[모드 선택] (스토어가 동의 기록을 지운다 — 목소리 동의가 싫으면 A를 고를 수 있다)
 *
 * 그림은 assets/ 에 있다 — 배경(bg/sky) · 로고(brand/logo-en) · 안내하는 우주인(characters/astronaut-guide) ·
 *   캐릭터 발밑을 가리는 구름(deco/cloud-front) · 별(deco/star-yellow).
 * 배치는 1920×1080 좌표 그대로다 (components/Stage.tsx) — 값은 styles/p02.css. [← 뒤로]는 공통 부품이다.
 *
 * 시안에는 "아무것도 체크하지 않은 모습" 한 장뿐이다. 나머지는 같은 모양으로 만들었다 (확인 필요 — 체크리스트 7-3):
 *   · 체크한 모습 — 네모가 남색으로 차고 흰 체크 표시
 *   · 덜 체크하고 [시작]을 눌렀을 때 — 제목 아래 한 줄이 안내("모두 동의해야 체험을 진행할 수 있어요")로 바뀌고,
 *     빠진 줄에 붉은(--d-warn) 테두리가 생기며 한 번 흔들린다
 *   · [자세히] · [전문 보기] 창
 *   · [시작] — 세 줄을 다 체크하기 전에는 흐린 모습(누르면 안내), 다 체크하면 또렷해지며 한 번 통 튄다 (2026-11-22 지정)
 * 사진 항목의 덧붙임 말("영상은 분석 및 프린트 화면 재생용, 체험 종료 시 삭제" — PAGE_SPEC)은 시안의 줄에 없어서
 *   그 항목의 [자세히] 창으로 옮겼다 (내용을 없애지는 않았다).
 *
 * 연달아 두드린 터치를 막는다 (동의 화면이라 저절로 체크되면 안 된다):
 *   · 화면이 바뀐 직후(0.4초) — P-01의 B 카드를 두 번 두드리면 둘째 터치가 이 화면의 체크 줄 · [시작]에 떨어진다
 *   · 창이 열리거나 닫힌 직후(0.4초) — [닫기]가 [전문 보기] · 셋째 줄 바로 위에 있어서, 닫자마자 다시 열리거나 체크가 바뀐다
 *
 * 동의 문구 (2026-12-11 사용자 "placeholder 다 확정해") — [자세히] · [전문 보기] 창 안을 항목별 표(docRows)로 채웠다.
 *    예전: PLACEHOLDER("동의 문구 전문 미확정 — 법무 검토") · 목소리 줄 덧붙임 말에 [임시 문구 · 법무 확인 전].
 *    내용은 지금 코드가 실제로 하는 일 그대로다 — 보내는 것(금지사항 4 · SPEC §6-2) · 기기 보관 일수(관리자 화면 값) · 서버 보관 1달 ·
 *    AI 학습 등 다른 목적에 쓰지 않음 · 받아쓰기 · 분석은 기기 안. 보내는 항목 · 기간이 바뀌면 이 표도 같이 바꾼다.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { narrate, sfx, useStopNarrationOnLeave } from '../audio/narration'
import { TAP_GUARD_MS } from '@shared/constants'
import type { Consents } from '@shared/types'
import { BackButton } from '../components/BackButton'
import { Screen } from '../components/Screen'
import { Stage } from '../components/Stage'
import { justChangedScreen, useSession } from '../store/session'
import skyUrl from '../assets/bg/sky.webp'
import logoEnUrl from '../assets/brand/logo-en.png'
import astronautGuideUrl from '../assets/characters/astronaut-guide.webp'
import cloudFrontUrl from '../assets/deco/cloud-front.webp'
import starYellowUrl from '../assets/deco/star-yellow.png'
import '../styles/p02.css'

type ConsentKey = keyof Consents
type Checked = Record<ConsentKey, boolean>

interface ConsentItem {
  key: ConsentKey
  /** 체크 항목 문구 — 시안 문구 (PAGE_SPEC P-02의 세 항목) */
  label: string
}

/** [자세히] · [전문 보기] 창의 한 줄 — 왼쪽 제목 · 오른쪽 내용 */
interface DocRow {
  head: string
  text: string
}

/** 보관 일수를 아직 못 읽었을 때 — 기본값 (main/settings.ts RETENTION_DAYS_DEFAULT) */
const RETENTION_DAYS_FALLBACK = 3

const ITEMS: ConsentItem[] = [
  { key: 'guardian', label: '보호자와 함께 체험합니다.' },
  {
    key: 'voice',
    label: '목소리 녹음·분석에 동의합니다.',
    // 2026-12-02 필수 동의에 기기 보관 · 목소리 서버 전송을 넣었다 (SPEC §10-2) — 문구는 아래 docRows('voice')
  },
  {
    key: 'photo',
    label: '사진 촬영·촬영 영상에 동의합니다.',
  },
]

const SUB_DEFAULT = '아래 내용에 모두 동의해야 체험할 수 있어요'
/** 덜 체크하고 [시작]을 눌렀을 때의 안내 — PAGE_SPEC P-02 문구 그대로 */
const SUB_WARN = '모두 동의해야 체험을 진행할 수 있어요'

/** 창에 띄우는 문서 — 항목 하나의 [자세히] 또는 전체 전문 */
type DocId = ConsentKey | 'full'

const FULL_DOC_TITLE = '개인정보 수집·이용 전문'

/** 동의를 거부했을 때 — 세 항목 모두 필수라 같은 말 */
const REFUSE = '동의하지 않을 수 있어요. 그러면 목소리 리포트 체험은 할 수 없고, 사진만 찍기(A)는 할 수 있어요.'

/**
 * [자세히] · [전문 보기] 창의 내용 (2026-12-11 확정). days = 이 기기 보관 일수 (관리자 화면 값 — 화면에 적힌 기간과 실제가 어긋나지 않게).
 * 이미 남긴 회차는 그때 동의한 일수를 넘기지 않는다 (main/retention.ts expiresAtOf).
 */
function docRows(doc: DocId, days: number): DocRow[] {
  const server = '네컷 사진 · 목소리 리포트(PDF) · 목소리 녹음 · 관찰 결과 · 보호자 이메일은 서버에 최대 1달 보관한 뒤 지워요.'
  const device = `리포트를 보내지 못했을 때 다시 보내기 위해, 목소리 녹음 · 분석 결과(받아쓴 글자 포함) · 보호자 이메일 · 네컷 사진을 이 기기에 최대 ${days}일 보관한 뒤 자동으로 지워요.`
  switch (doc) {
    case 'guardian':
      return [
        { head: '왜 묻나요', text: '만 14세 미만 아이의 개인정보는 보호자(법정대리인)가 동의해야 받을 수 있어요.' },
        { head: '확인하는 것', text: '보호자님이 아이 옆에서 내용을 보고 직접 동의하는지' },
        { head: '동의하지 않으면', text: REFUSE },
      ]
    case 'voice':
      return [
        {
          head: '받는 것',
          text: '목소리 녹음(문장마다 1개 · 최대 2개) · 받아쓴 글자와 소리 관찰 결과 · 아이 나이(만 4세 · 5세 · 6세 이상) · 고른 직업 · 체험 시각과 체험 시간 · 보호자 이메일',
        },
        {
          head: '쓰는 곳',
          text: '목소리 관찰 리포트를 만들어 보호자님 메일로 보내고, 리포트 내용 확인과 문의 대응에 써요. AI 학습 등 다른 목적으로는 쓰지 않아요.',
        },
        { head: '분석', text: '받아쓰기와 분석은 이 기기 안에서만 해요. 외부 분석 서비스로 보내지 않아요.' },
        { head: '보관', text: `${server} ${device}` },
        { head: '동의하지 않으면', text: REFUSE },
      ]
    case 'photo':
      return [
        { head: '받는 것', text: '사진 4장 · 촬영하는 동안의 장면 영상 · 네컷 사진' },
        {
          head: '쓰는 곳',
          text: '네컷 사진을 인쇄하고 리포트 메일에 붙여 보내요. 장면 영상은 분석 및 프린트 화면에서 다시 보여 주는 데만 써요.',
        },
        {
          head: '보관',
          text: `사진 4장과 장면 영상은 체험이 끝나면 바로 지워요. 네컷 사진은 서버에 최대 1달 · 이 기기에 최대 ${days}일 보관한 뒤 지워요.`,
        },
        { head: '동의하지 않으면', text: REFUSE },
      ]
    case 'full':
      return [
        { head: '개인정보처리자', text: '주식회사 왓위케어 (마이 드림 보이스 운영)' },
        {
          head: '받는 것',
          text: '보호자 이메일 · 아이 나이(만 4세 · 5세 · 6세 이상) · 고른 직업 · 목소리 녹음(최대 2개) · 받아쓴 글자와 소리 관찰 결과 · 체험 시각과 체험 시간 · 사진 4장 · 장면 영상 · 네컷 사진',
        },
        {
          head: '쓰는 곳',
          text: '목소리 관찰 리포트 만들기 · 보호자님 메일로 리포트와 네컷 사진 보내기 · 네컷 사진 인쇄 · 리포트 내용 확인과 문의 대응. AI 학습 등 다른 목적으로는 쓰지 않아요.',
        },
        {
          head: '밖으로 보내는 것',
          text: '서버로는 네컷 사진 · 리포트(PDF) · 관찰 결과 · 나이 · 직업 · 체험 시각과 시간 · 보호자 이메일 · 목소리 녹음(최대 2개)만 보내요. 사진 4장 · 장면 영상 · 받아쓴 글자 · 점수는 보내지 않아요.',
        },
        { head: '분석', text: '받아쓰기와 분석은 이 기기 안에서만 해요. 외부 분석 서비스로 보내지 않아요.' },
        { head: '보관 기간', text: `${server} ${device} 사진 4장과 장면 영상은 체험이 끝나면 바로 지워요.` },
        { head: '동의하지 않으면', text: REFUSE },
        { head: '문의 · 삭제 요청', text: '체험관 직원에게 말씀해 주세요.' },
      ]
  }
}

function docItem(doc: DocId): ConsentItem | undefined {
  return doc === 'full' ? undefined : ITEMS.find((item) => item.key === doc)
}

function Chevron(): ReactNode {
  return (
    <svg className="p02-chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M8 4l8 8-8 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function P02Consent(): ReactNode {
  const setConsents = useSession((s) => s.setConsents)
  const next = useSession((s) => s.next)
  const back = useSession((s) => s.back)

  // P-02a[보호자 연결]에서 [뒤로]로 돌아오면 동의 기록이 남아 있다 — 체크해 둔 그대로 보여 준다.
  // (P-01까지 돌아갔다 오면 스토어가 기록을 지웠으므로 빈 칸에서 시작한다)
  const [checked, setChecked] = useState<Checked>(() => {
    const saved = useSession.getState().session.consents
    return {
      guardian: saved?.guardian === true,
      voice: saved?.voice === true,
      photo: saved?.photo === true,
    }
  })
  /** 덜 체크한 채 [시작]을 누른 횟수 — 0보다 크면 빠진 항목을 강조한다. 누를 때마다 바뀌므로 흔들림도 다시 돈다 */
  const [warnCount, setWarnCount] = useState(0)
  const [doc, setDoc] = useState<DocId | null>(null)

  /** 창이 마지막으로 열리거나 닫힌 때 — 그 직후의 터치는 받지 않는다 (위 머리말) */
  const docChangedAt = useRef(-Infinity)
  const docJustChanged = (): boolean => performance.now() - docChangedAt.current < TAP_GUARD_MS

  const allChecked = ITEMS.every((item) => checked[item.key])

  // 보관 일수 — 관리자 화면에서 바꾼 값 (메인이 알려 준다)
  const [retentionDays, setRetentionDays] = useState(RETENTION_DAYS_FALLBACK)
  useEffect(() => {
    let alive = true
    void window.api.system.envInfo().then(
      (env) => {
        if (alive) setRetentionDays(env.retentionDays)
      },
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [])
  const showWarn = warnCount > 0 && !allChecked

  // 화면 안내 (뒤로 돌아와 다시 열려도 한 번 더 말한다)
  useStopNarrationOnLeave()
  useEffect(() => {
    narrate('p02-enter')
  }, [])

  function showDoc(next: DocId | null): void {
    if (justChangedScreen() || docJustChanged()) return
    docChangedAt.current = performance.now()
    if (next) sfx('press-detail')
    setDoc(next)
  }

  function toggle(key: ConsentKey): void {
    if (justChangedScreen() || docJustChanged()) return
    if (!checked[key]) sfx('consent-check') // 체크할 때만 — 해제할 때는 소리 없음
    setChecked((c) => ({ ...c, [key]: !c[key] }))
  }

  // [시작]은 항상 누를 수 있다 — 덜 체크했으면 넘어가지 않고 안내한다
  function start(): void {
    if (justChangedScreen() || docJustChanged()) return
    if (!allChecked) {
      setWarnCount((n) => n + 1)
      narrate('p02-warn')
      return
    }
    sfx('press-next')
    setConsents({ guardian: true, voice: true, photo: true })
    next() // → P-02a
  }

  const openItem = doc ? docItem(doc) : undefined

  return (
    <Screen id="P-02" designed>
      <div className="p02">
        <Stage background={skyUrl}>
          <img className="p02-logo" src={logoEnUrl} alt="MY DREAM VOICE" draggable={false} />

          <BackButton onClick={back} />

          <img className="p02-star" src={starYellowUrl} alt="" draggable={false} />

          <h1 className="p02-title">보호자님, 함께 확인해 주세요</h1>
          <p className="p02-sub" role="alert" data-warn={showWarn}>
            {showWarn ? SUB_WARN : SUB_DEFAULT}
          </p>

          <div className="p02-card">
            <ul className="p02-list">
              {ITEMS.map((item) => {
                const isChecked = checked[item.key]
                const isMissing = showWarn && !isChecked
                return (
                  <li
                    // 빠진 줄은 [시작]을 다시 누를 때마다 새로 그려서 흔들림이 다시 돈다
                    key={isMissing ? `${item.key}-${warnCount}` : item.key}
                    className="p02-item"
                    data-checked={isChecked}
                    data-missing={isMissing}
                  >
                    {/* 줄 전체(자세히 버튼 빼고)가 체크 영역이다 */}
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isChecked}
                      className="p02-item__check"
                      onClick={() => toggle(item.key)}
                    >
                      <span className="p02-item__box" aria-hidden="true">
                        <svg viewBox="0 0 48 48" focusable="false">
                          <path
                            d="M11 25.5l9 9L37.5 15"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="6.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </span>
                      <span className="p02-item__badge">필수</span>
                      <span className="p02-item__label">{item.label}</span>
                    </button>
                    <button
                      type="button"
                      className="p02-item__more"
                      onClick={() => showDoc(item.key)}
                    >
                      자세히
                      <Chevron />
                    </button>
                  </li>
                )
              })}
            </ul>

            <button type="button" className="p02-full" onClick={() => showDoc('full')}>
              개인정보 수집·이용 전문 보기
              <Chevron />
            </button>
          </div>

          {/* 안내하는 캐릭터 — 카드 왼쪽 아래 모서리 앞에 서 있고, 발밑은 구름이 가린다. 꾸밈이라 터치는 받지 않는다 */}
          <img className="p02-char" src={astronautGuideUrl} alt="" draggable={false} />
          <img className="p02-cloud" src={cloudFrontUrl} alt="" draggable={false} />

          {/* 다 체크하기 전에는 흐린 모습이다 (data-ready) — 그래도 눌리고, 누르면 안내가 뜬다 */}
          <button type="button" className="p02-start" data-ready={allChecked} onClick={start}>
            <span className="p02-start__label">시작</span>
            <span className="p02-start__arrow" aria-hidden="true">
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
          </button>

          {doc && (
            <div
              className="p02-doc"
              role="dialog"
              aria-modal="true"
              aria-label={openItem?.label ?? FULL_DOC_TITLE}
            >
              <div className="p02-doc__panel">
                <strong className="p02-doc__title">{openItem?.label ?? FULL_DOC_TITLE}</strong>
                <dl className="p02-doc__body">
                  {docRows(doc, retentionDays).map((row) => (
                    <div className="p02-doc__row" key={row.head}>
                      <dt>{row.head}</dt>
                      <dd>{row.text}</dd>
                    </div>
                  ))}
                </dl>
                <button type="button" className="p02-doc__close" onClick={() => showDoc(null)}>
                  닫기
                </button>
              </div>
            </div>
          )}
        </Stage>
      </div>
    </Screen>
  )
}
