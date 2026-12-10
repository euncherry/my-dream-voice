/**
 * P-05 [발화] — B모드 전용 · 🎨 디자인 입힘 (2026-11-23 — 새 흐름: 버튼 없음 · 띵 신호 · "준비 완료!" 연습)
 *
 * 근거: docs/P05_SCENARIO.md (흐름 · 대사 · 장면 번호) · PAGE_SPEC P-05 · SPEC §2 · 디자인 시안(발화 화면 — 가운데 카드 안에서 장면이 넘어간다)
 * 대본: p05/script.ts · 따라 말할 문장: shared/jobs.ts · 그림 · 목소리 파일: p05/media.ts · 녹음: p05/voiceRecorder.ts
 *
 * 흐름 (시나리오 §1) — 버튼 없이 저절로 흘러간다
 *   A 인사 · 역할 → B 임무 → C 신호 설명(진짜 띵을 한 번 들려준다) + 짝꿍 시범
 *   → D 연습 "준비 완료!" (반짝 + 띵 → 녹음 — 분석 안 함, 목소리 크기만)
 *   → E 반응 (연습은 한 번만 — 2026-11-24): 크게 = 칭찬 / 작게 = "○○가 너~무 멀리 있나 봐" / 무음 = "아직 못 들었나 봐!"
 *     작게 · 무음은 캐릭터가 다시 보여 준다 — "내가 다시 해 볼게!" → 진짜 띵(마이크 반짝) → "준비 완료!" + 게이지 꽉 (redo — 2026-11-28) 뒤 넘어간다 (아이에게 다시 시키지 않는다)
 *   → F1 문장 ① (소개 → 이끔이 문장 시범 → 띵 → 녹음 → "잘 듣고 있어요" → 응원, 또는 다시 말하기 1회)
 *   → G 이어 주기 → F2 문장 ② → I 마무리 → P-06
 *   어느 나이든 문장을 한 번에 말한다 (2026-11-24 만 4세 어절 끊기 없앰 — 대신 만 4 · 5 · 6세 이상 문장이 다 다르다).
 *
 * 화면 (시안): 위 제목(직업마다) · 가운데 흰 카드 = [직업 이름 · 진행 점] + 장면 그림(넘어간다) + 그림 안 자막 + 그림 아래 큰 글씨
 *   큰 글씨 = 아이가 따라 말할 말 ("준비 완료!" · 그 문장). 안내 대사 동안은 비운다.
 *   아래 알약 = 누르지 않는 마이크 표시 (시안의 [말하기 시작] 자리 — 버튼은 없앴다): 먼저 들어 봐요 → 녹음 중(빨간 마이크 + 실제 목소리 파형) → 잘 듣고 있어요
 *   마이크를 못 켜면 그 자리가 [다시 시도] 버튼이 된다 (직원용 — M-02 안내와 같이).
 *
 * ⚠️ CLAUDE.md 금지사항
 *   2 — WAV 저장 · 받아쓰기는 메인(window.api)
 *   5 — 마이크 DSP 전부 false (voiceRecorder)
 *   6 — 녹음 중에는 어떤 소리도 내지 않는다: 띵이 끝난 뒤 녹음을 시작하고, 녹음 동안 muteClips로 잠근다
 *   7 · 8 — 인식률 · 받아쓴 글자 · 목소리 크기 숫자는 화면 어디에도 내보내지 않는다 (개발용 띠 포함).
 *           아이에게는 응원 · "한 번 더 듣고 싶대"만 들린다
 *
 * 받아쓰기는 실제다 (2026-12-02 — src/main/stt.ts → 사이드카 faster-whisper). 개발용 띠에서 '직접 고르기'로 바꾸면
 *    통과/실패/무음 버튼으로 결과를 지어낸다 (스토어의 mockStt — 사이드카 없이 다시 말하기 흐름을 볼 때).
 * ⚠️ 그림 · 목소리 파일이 없으면 임시 판(장면 번호 + 설명)과 자막만 — 파일을 넣으면 바뀐다 (assets/p05/README.md).
 */

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { BackButton } from '../components/BackButton'
import { DevStrip, Screen } from '../components/Screen'
import { Stage } from '../components/Stage'
import { justChangedScreen, useSession } from '../store/session'
import { stopAll } from '../audio/playback'
import { muteClips, playClip, stopClips } from '../audio/clips'
import { narrate } from '../audio/narration'
import { DSP_OFF } from '../audio/useAudioCapture'
import {
  BEAT_GAP_MS,
  DING_TO_RECORD_MS,
  RECORD_MAX_LINE_MS,
  RECORD_MAX_WORD_MS,
  RECORD_SPEAKING_MAX_LINE_MS,
  RECORD_SPEAKING_MAX_WORD_MS,
  RETRY_MIN_RECOGNITION,
  STT_MAX_WAIT_MS,
  STT_MIN_SHOW_MS,
  SUBTITLE_MIN_MS,
  SUBTITLE_MS_PER_CHAR,
  VOICE_MIN_MS,
} from '@shared/constants'
import { jobLabel, scenarioFor } from '@shared/jobs'
import type { AgeGroup, JobId, MockSttOutcome, SpeechLine, SpeechPart } from '@shared/types'
import { COMMON, SCRIPTS, lineScene, partnerOf, sceneId, type Kid, type LayeredScene, type SceneProp, type Who } from '../p05/script'
import {
  DING_URL,
  layerUrl,
  measurePanel,
  measureSprite,
  panelOf,
  preloadLayers,
  preloadScenes,
  sceneUrl,
  spriteOf,
  voiceUrl,
  type ScenePanel,
  type SpriteBox,
} from '../p05/media'
import { FLOOR_DB, VoiceRecorder, type RecordResult } from '../p05/voiceRecorder'
import type { VoiceThresholds } from '@shared/voiceLevel'
import skyUrl from '../assets/bg/sky.webp'
import logoEnUrl from '../assets/brand/logo-en.png'
import starYellowUrl from '../assets/deco/star-yellow.png'
import '../styles/p05.css'

/** 아래 마이크 알약의 모습 */
type MicState =
  | 'wait' // 캐릭터가 말하는 중 — "먼저 들어 봐요"
  | 'demo' // 반짝이지만 녹음은 안 한다 — 신호 설명의 진짜 띵 · "이렇게 되면 말하면 돼!" · 시범과 다시 보여 주기의 띵 · 캐릭터의 "준비 완료!" (2026-11-28)
  | 'live' // 띵 → 녹음 중 — "지금 말해요!" (반짝)
  | 'listening' // 받아쓰기 기다림 — "잘 듣고 있어요"
  | 'error' // 마이크를 못 켰다 — [다시 시도]

/** 진행 점 — 연습 / 문장 ① / 문장 ② */
type Progress = 'practice' | 0 | 1

/** 그림 아래 큰 글씨 — 따라 말할 말 (만 4세는 어절마다 나뉜다) */
interface Big {
  words: string[]
  /** 지금 따라 할 어절 — 만 4세만 */
  current: number | null
}

/**
 * 그림 칸 아래 진행 바 — 칸으로 나뉜다. 튜토리얼(인사 ~ "준비 완료!" 연습 반응)과 문장 2개를 따로 센다:
 * 연습이 끝나면 바가 비워지고 문장 바가 새로 시작한다 (2026-11-23 지정).
 * 다시 하기(09 · 11 · 문장 다시 듣기)와 만 4세 어절은 칸을 넘기지 않는다.
 */
const BAR_STEPS = { tutorial: 7, story: 6 } as const

interface Bar {
  part: keyof typeof BAR_STEPS
  /** 채워진 칸 수 (지금 보이는 단계까지) */
  done: number
}

interface View {
  /** 장면 번호 뒤 두 자리 ('01' ~ '14' · '10b' · '13b') */
  scene: string
  /** 그림 안 자막 — 캐릭터가 지금 하는 말 */
  subtitle: string | null
  /** 지금 말하는 아이 — 말풍선 꼬리가 그 아이를 가리킨다 */
  who: Who | null
  big: Big | null
  mic: MicState
  progress: Progress
  bar: Bar
  /** 개발용 — 흐름 확인 스크립트가 읽는다 (data-step) */
  step: string
  /**
   * 목소리 게이지 — 아이 차례에 마이크 소리를 따라 차오른 높이 (0 ~ 1 · 그 녹음의 최고치 유지).
   * 없으면 장면에 정해 둔 높이(layered.gauge). 대사(say)가 나오면 다시 없앤다
   */
  gauge?: number
}

/** 개발용 — 다음 녹음의 목소리 크기를 정해 버린다 (마이크 없는 PC · 가짜 마이크로 갈래 확인) */
type VoiceForce = 'auto' | 'loud' | 'quiet' | 'silent'

/**
 * 녹음 한 번의 결과.
 * ⚠️ 화면에 내보내지 않는다 — state가 아니라 ref에만 둔다 (CLAUDE.md 금지사항 7 · 8).
 */
interface Attempt {
  /** 저장한 WAV. 말소리가 없었으면 없다 */
  wav?: string
  silent: boolean
  transcript?: string
  cer?: number
}

interface At {
  turn: 0 | 1
  part: number
}

/** 화면을 떠나 흐름을 멈출 때 던진다 */
class Stopped extends Error {}

/** 자막이 이 글자 수(띄어쓰기 빼고)보다 길면 글자를 조금 줄여 두 줄 안에 넣는다 (styles/p05.css data-long) */
const SUBTITLE_LONG_CHARS = 36

/** 장면 그림 칸의 폭 (styles/p05.css .p05-frame — 2026-11-27 1338 → 1526) */
const FRAME_W = 1526

/** 대사 없는 첫 장면 '00'을 보여 주는 시간 (2026-11-24 지정 — "0.5초 뒤 원래 장면으로") */
const OPENING_MS = 500


/**
 * 레이어 장면의 인물 자리 — 판 기준 비율 (A-01 완성 그림에서 잰 값).
 *   CAST_CX: 헬멧 가운데의 가로 자리 · BODY_H: 헬멧 꼭대기 ~ 발끝 키 (판 높이 대비 — 1보다 커서 헬멧이 판 위로 튀어나온다)
 *   FEET: 발끝의 세로 자리 (판 높이 대비)
 *   장면마다 `cast`로 바꿀 수 있다 — A-04부터 두 아이가 살짝 멀어져 가운데에 마이크 자리 (2026-11-26)
 */
const CAST_CX = { girl: 0.36, boy: 0.595 } as const
const BODY_H = 1.085
const FEET = 0.965

/** 인물 포즈가 바뀔 때 겹쳐 바뀌는 시간 (styles/p05.css p05-sprite-in · out 과 맞춘다) */
const POSE_FADE_MS = 320

/**
 * 녹음 중 파형 — 막대 수 · 한 막대의 시간 · 높이로 바꾸는 소리 크기 범위(dBFS) · 조용할 때 높이.
 * 범위의 아래 끝은 말소리 기준보다 WAVE_BELOW_START_DB 아래 (2026-12-07 — 전에는 -60 고정이라 잡음만으로 막대가 40% 섰다)
 */
const WAVE_BARS = 21
const WAVE_STEP_MS = 50
const WAVE_BELOW_START_DB = 6
const WAVE_MAX_DB = -12
const WAVE_FLOOR = 0.1

/** 녹음 시간 — 말이 없을 때 끝나는 시간 · 말하는 중에 끝나는 시간 (2026-12-06 — 말하는 중에는 maxMs에 끊지 않는다) */
interface RecordLimits {
  maxMs: number
  speakingMaxMs: number
}
const WORD_LIMITS: RecordLimits = { maxMs: RECORD_MAX_WORD_MS, speakingMaxMs: RECORD_SPEAKING_MAX_WORD_MS }
const LINE_LIMITS: RecordLimits = { maxMs: RECORD_MAX_LINE_MS, speakingMaxMs: RECORD_SPEAKING_MAX_LINE_MS }

/** M-02에 띄우는 문구 — 아이가 읽어도 무섭지 않게 */
const MIC_MESSAGE = '마이크를 준비하고 있어요. 옆의 직원에게 알려주세요!'

/** 인식률 = 1 − 글자 CER. 무음은 가장 낮고, 받아쓰기가 시간 초과 · 실패(cer 없음)면 통과로 본다 */
function recognitionOf(attempt: Attempt): number {
  if (attempt.silent) return Number.NEGATIVE_INFINITY
  if (attempt.cer === undefined) return 1
  return 1 - attempt.cer
}

/** 통과 = 무음이 아니고 인식률이 기준 이상 (SPEC §2 · T-10) */
function passes(attempt: Attempt): boolean {
  return !attempt.silent && recognitionOf(attempt) >= RETRY_MIN_RECOGNITION
}

/**
 * 남길 녹음을 고른다 — 인식률이 높은 쪽 (같으면 나중 녹음).
 * 전부 무음(또는 녹음 없음)이면 아무것도 남기지 않는다 — 그 문장에 나와야 할 소리는 나온 개수 0으로 센다 (2026-12-03 — 예전: 판단 보류).
 * 한쪽만 받아쓰기가 있으면 받아쓰기가 있는 쪽 (V2_BUILD_CHECKLIST §2 — P-07 정밀 분석이 같이 쓴다).
 */
function chooseAttempt(attempts: Attempt[]): { keep: Attempt | null; drop: Attempt[] } {
  let keep: Attempt | null = null
  for (const attempt of attempts) {
    if (attempt.silent) continue
    if (!keep) {
      keep = attempt
      continue
    }
    const known = attempt.cer !== undefined
    const keepKnown = keep.cer !== undefined
    if (known !== keepKnown) {
      if (known) keep = attempt
      continue
    }
    if (recognitionOf(attempt) >= recognitionOf(keep)) keep = attempt
  }
  return { keep, drop: attempts.filter((a) => a !== keep) }
}

/** 목소리 파일이 없을 때 자막을 보여 주는 시간 */
function subtitleMs(text: string): number {
  return Math.max(SUBTITLE_MIN_MS, text.replace(/\s/g, '').length * SUBTITLE_MS_PER_CHAR)
}

export function P05Speak(): ReactNode {
  const sessionId = useSession((s) => s.session.sessionId)
  const job = useSession((s) => s.session.job)
  const ageGroup = useSession((s) => s.session.ageGroup)
  const goto = useSession((s) => s.goto)

  // 세션 · 직업 · 연령 없이 들어온 경우 (개발용 화면 이동으로 건너뛴 경우 등)
  if (!sessionId || !job || !ageGroup) {
    return (
      <Screen id="P-05" note="세션 정보 없음">
        <p className="screen__sub">
          세션 · 직업 · 연령이 정해지지 않아 발화를 시작할 수 없습니다. P-00부터 다시 진행해 주세요.
        </p>
        <DevStrip label="세션 없음">
          <button className="btn btn--sm" onClick={() => goto('P-00')}>
            P-00으로
          </button>
        </DevStrip>
      </Screen>
    )
  }

  return <SpeakFlow sessionId={sessionId} job={job} ageGroup={ageGroup} />
}

function SpeakFlow({
  sessionId,
  job,
  ageGroup,
}: {
  sessionId: string
  job: JobId
  ageGroup: AgeGroup
}): ReactNode {
  const patch = useSession((s) => s.patch)
  const next = useSession((s) => s.next)
  const back = useSession((s) => s.back)
  const setFallback = useSession((s) => s.setFallback)
  const mockStt = useSession((s) => s.mockStt)

  const script = SCRIPTS[job]
  const scenario = useMemo(() => scenarioFor(job, ageGroup), [job, ageGroup])

  const [view, setView] = useState<View>({
    scene: SCRIPTS[job].layered?.['00'] ? '00' : '01',
    subtitle: null,
    who: null,
    big: null,
    mic: 'wait',
    progress: 'practice',
    bar: { part: 'tutorial', done: 0 },
    step: 'start',
  })
  /** MOCK: 개발용 받아쓰기 결과 버튼이 떠 있는가 */
  const [pickOpen, setPickOpen] = useState(false)
  const [voiceForce, setVoiceForce] = useState<VoiceForce>('auto')

  const recorderRef = useRef<VoiceRecorder | null>(null)
  if (!recorderRef.current) recorderRef.current = new VoiceRecorder()
  /** 지금 돌고 있는 흐름 — 화면을 떠나면 alive = false */
  const runRef = useRef<{ alive: boolean } | null>(null)
  /**
   * 개발용 [일시정지] — 디자인 확인용 (2026-11-27). 지금 대사가 끝나면 그 장면 · 자막 그대로 멈춰 서고, [계속]을 누르면 다음으로 간다.
   * 녹음 · 받아쓰기 중에 누르면 그것이 끝난 뒤 다음 대사에서 멈춘다
   */
  const pausedRef = useRef(false)
  const resumeRef = useRef<(() => void) | null>(null)
  const [paused, setPaused] = useState(false)
  const timersRef = useRef(new Set<number>())
  /** 녹음 중 · 받아쓰기 중 — [뒤로]를 받지 않는다 */
  const busyRef = useRef(false)
  /** 구간마다 쌓는 결과 — 세션에 적는다 */
  const speechRef = useRef<SpeechLine[]>([])
  /** 지금 구간의 녹음들 (최대 2번) — ⚠️ 화면에 내보내지 않는다 */
  const attemptsRef = useRef<Attempt[]>([])
  /** 저장해 둔 WAV — [뒤로]로 나가면 지운다 */
  const savedRef = useRef(new Set<string>())
  const pickRef = useRef<((outcome: MockSttOutcome) => void) | null>(null)
  const micChoiceRef = useRef<((choice: 'retry' | 'skip') => void) | null>(null)
  const voiceForceRef = useRef<VoiceForce>('auto')
  const micRef = useRef<HTMLDivElement>(null)
  const lineRef = useRef<HTMLParagraphElement>(null)

  voiceForceRef.current = voiceForce

  /** 녹음 중 파형 — 막대마다 지나간 소리 크기 (오른쪽이 지금). 다시 그리지 않고 막대 높이만 바꾼다 */
  const waveRef = useRef({ bars: new Array<number>(WAVE_BARS).fill(0), peak: FLOOR_DB, at: 0 })

  function drawWave(): void {
    const bars = micRef.current?.querySelectorAll<HTMLElement>('.p05-wave i')
    bars?.forEach((el, i) => {
      const h = Math.max(WAVE_FLOOR, waveRef.current.bars[i] ?? 0)
      el.style.transform = `scaleY(${h.toFixed(3)})`
    })
  }

  /** 소리 크기(dBFS · 20ms마다) → 50ms마다 가장 큰 값을 막대 하나로 */
  function paintLevel(db: number, th: VoiceThresholds): void {
    const w = waveRef.current
    w.peak = Math.max(w.peak, db)
    const now = performance.now()
    if (now - w.at < WAVE_STEP_MS) return
    w.at = now
    const min = th.startDb - WAVE_BELOW_START_DB
    const h = Math.min(1, Math.max(0, (w.peak - min) / (WAVE_MAX_DB - min)))
    w.peak = FLOOR_DB
    w.bars.push(Math.sqrt(h))
    w.bars.shift()
    drawWave()
  }

  /**
   * 목소리 게이지 — 지금 녹음의 상태. shown = 그려 둔 높이 · peak = 가장 큰 소리 ·
   * run = 말소리가 이어진 시간 · voiced = 말을 시작했다 · at = 지난번 시각
   */
  const gaugeRef = useRef({ shown: 0, peak: FLOOR_DB, run: 0, voiced: false, at: 0 })

  function resetGauge(): void {
    gaugeRef.current = { shown: 0, peak: FLOOR_DB, run: 0, voiced: false, at: 0 }
  }

  /**
   * 소리 크기 → 게이지 높이 (docs/P05_SCENARIO.md 목소리 게이지 · 2026-11-26).
   * 빈칸 = 말소리 기준(th.startDb) · 꽉 참 = "크게" 기준(th.loudDb) — 연습의 크게 · 작게 · 무음 반응과 같은 기준.
   * 두 기준은 그 자리 바닥 잡음을 따라 움직인다 (녹음기가 잰다 · shared/voiceLevel.ts · 2026-12-07).
   * 녹음기(voiceRecorder)처럼 말소리가 VOICE_MIN_MS 넘게 이어져야 "말을 시작했다"로 치고 그때부터 차오른다 —
   * 짧은 딸깍 소리에 꽉 찼는데 반응은 "무음"이 되지 않게. 그 녹음에서 가장 컸던 높이 밑으로는 내려가지 않는다
   */
  function paintGauge(db: number, th: VoiceThresholds): void {
    const g = gaugeRef.current
    const now = performance.now()
    const dt = g.at ? now - g.at : 0
    g.at = now
    g.peak = Math.max(g.peak, db)
    if (db >= th.startDb) {
      g.run += dt
      if (g.run >= VOICE_MIN_MS) g.voiced = true
    } else {
      g.run = 0
    }
    if (!g.voiced) return
    const h = Math.min(1, Math.max(0, (g.peak - th.startDb) / (th.loudDb - th.startDb)))
    // 2%씩 끊어서 다시 그린다 (20ms마다 그리지 않게) — 꽉 차는 순간은 바로
    if (h < g.shown + GAUGE_STEP && !(h === 1 && g.shown < 1)) return
    g.shown = h
    setView((v) => ({ ...v, gauge: h }))
  }

  function onLevel(db: number, th: VoiceThresholds): void {
    paintLevel(db, th)
    paintGauge(db, th)
  }

  function resetWave(): void {
    waveRef.current = { bars: new Array<number>(WAVE_BARS).fill(0), peak: FLOOR_DB, at: 0 }
    drawWave()
  }

  /** 흐름을 멈추고 소리 · 마이크 · 타이머를 정리한다 (화면을 떠날 때 · [뒤로]) */
  function stopFlow(): void {
    if (runRef.current) runRef.current.alive = false
    timersRef.current.forEach((id) => window.clearTimeout(id))
    timersRef.current.clear()
    pickRef.current = null
    micChoiceRef.current = null
    stopClips()
    muteClips(false)
    recorderRef.current?.close()
    busyRef.current = false
  }

  // ────────────────────────────────────────────────
  // 흐름 — 버튼 없이 저절로 (시나리오 §1)
  // ────────────────────────────────────────────────

  async function flow(run: { alive: boolean }): Promise<void> {
    const recorder = recorderRef.current!
    const L = script.lines
    /** 말하는 아이 — 이끔(문장을 들려주는 쪽) · 짝꿍(아이 편) */
    const LEAD: Who = script.lead
    const PARTNER: Who = partnerOf(script.lead)
    const older = ageGroup === '6+'

    const check = (): void => {
      if (!run.alive) throw new Stopped()
    }
    const set = (change: Partial<View>): void => {
      check()
      setView((v) => ({ ...v, ...change }))
    }
    const sleep = (ms: number): Promise<void> =>
      new Promise<void>((resolve) => {
        const id = window.setTimeout(() => {
          timersRef.current.delete(id)
          resolve()
        }, ms)
        timersRef.current.add(id)
      }).then(check)

    /**
     * 캐릭터 대사 하나 — 장면 + 자막 + 목소리(없으면 자막 시간만).
     * keepGauge: 목소리 게이지를 아이가 방금 채운 만큼 그대로 둔다 (작게 반응 A-08 — 2026-11-27). 아니면 장면에 정한 값으로
     * mic: 대사 동안의 마이크 모습 — 보통은 'wait'(먼저 들어 봐요). 'demo'면 띵 때처럼 빛나는 채로 말한다 (2026-11-28 "이렇게 되면 말하면 돼!")
     */
    async function say(
      scene: string,
      text: string,
      key: string,
      who: Who,
      keepGauge = false,
      mic: MicState = 'wait',
    ): Promise<void> {
      const startedAt = performance.now()
      set({ scene, subtitle: text, who, mic, step: key, ...(keepGauge ? {} : { gauge: undefined }) })
      await playClip(voiceUrl(job, key), subtitleMs(text)).done
      check()
      // 대사보다 긴 움직임이 있는 장면 — 그 움직임이 끝날 때까지 머문다 (LayeredScene.hold — A-12 발사 · A-07-2 새 별 · P-12 순찰차)
      const hold = SCRIPTS[job].layered?.[scene]?.hold
      if (hold) {
        const left = hold - (performance.now() - startedAt)
        if (left > 0) {
          await sleep(left)
          check()
        }
      }
      // 개발용 [일시정지] — 이 대사 장면 그대로 멈춰 선다
      while (pausedRef.current) {
        await new Promise<void>((resolve) => {
          resumeRef.current = resolve
        })
        check()
      }
      await sleep(BEAT_GAP_MS)
    }

    /**
     * 시범 · 다시 보여 주기 — 목소리 게이지가 캐릭터의 외침에 맞춰 차오른다 (from → 꽉 · delayMs 뒤부터 ms 동안 여섯 걸음).
     * from: 지금 차 있는 높이 (시범은 빈칸 0 · 다시 보여 주기는 아이가 방금 채운 만큼 — 거기서 내려가지 않게).
     * 흐름이 멈추면 타이머도 같이 치워진다 (stopFlow)
     */
    function fillGauge(delayMs: number, ms: number, from = 0): void {
      const STEPS = 6
      for (let i = 1; i <= STEPS; i++) {
        const id = window.setTimeout(() => {
          timersRef.current.delete(id)
          if (run.alive) setView((v) => ({ ...v, gauge: from + ((1 - from) * i) / STEPS }))
        }, delayMs + (ms * i) / STEPS)
        timersRef.current.add(id)
      }
    }

    /**
     * 다시 보여 주기 — 연습의 작게 · 무음 반응 끝 (2026-11-28 — 시범과 같은 모양으로):
     * "내가 다시 해 볼게!"(04 · 게이지는 아이가 채운 만큼 그대로) → 진짜 띵(마이크 반짝 · 말풍선 없음) → "준비 완료!"(shoutScene · 마이크는 빛나는 채로 · 게이지가 꽉 차오른다).
     * 아이에게 다시 시키지 않는다 — 캐릭터가 보여 주기만 하고 넘어간다 (2026-11-24 사용자 결정)
     */
    async function redo(key: 'quiet' | 'silent', who: Who, shoutScene: string): Promise<void> {
      await say('04', COMMON.redo, `${key}-redo`, who, true)
      set({ mic: 'demo', step: `${key}:ding`, subtitle: null })
      await playClip(DING_URL, 600).done
      check()
      await sleep(DING_TO_RECORD_MS)
      fillGauge(150, 600, gaugeRef.current.shown)
      await say(shoutScene, COMMON.practiceWord, `${key}-word`, who, true, 'demo')
    }

    /**
     * 문장마다 다른 그림을 쓸 수 있는 장면 — 문장 ①은 `<장면>-1`, 문장 ②는 `<장면>-2`가 있으면 그것 · 없으면 연습과 같은 장면
     * (-2: 2026-11-27 우주비행사 — 발사한 뒤라 달이 아니라 우주에서 · -1: 2026-11-30 아이돌 — 연습에서 무대 조명이 켜진 뒤).
     * 06 아이 차례 · 11 다시 말하기 · 07 통과 반응
     */
    function turnScene(scene: string, turn: number): string {
      // 문장 ①도 `<장면>-1`이 있으면 그것 (2026-11-30 아이돌 — 연습의 "준비 완료!"로 무대 조명이 켜진 뒤라
      // 문장 ①의 아이 차례는 연습 때(06 — 어둑한 무대)와 그림이 달라야 한다). 없으면 연습과 같은 장면 그대로.
      // 같은 날부터 레이어 장면뿐 아니라 완성 그림 파일(S-06-1.webp 등)도 본다 — sceneOr와 같다
      return sceneOr(`${scene}-${turn + 1}`, scene)
    }

    /** 그 직업에 이 장면의 그림(레이어 장면 · 완성 그림 파일 — 이름은 P-06-a처럼 직업 글자가 붙는다)이 있으면 그 장면, 없으면 대신 쓸 장면 */
    function sceneOr(scene: string, fallback: string): string {
      return SCRIPTS[job].layered?.[scene] || sceneUrl(job, sceneId(job, scene)) ? scene : fallback
    }

    /** 마이크를 연다 — 못 열면 M-02 + [다시 시도]. 개발용 [녹음 없이 넘기기]면 false */
    async function ensureMic(): Promise<boolean> {
      while (!recorder.isOpen) {
        try {
          await recorder.open()
          check()
        } catch (e) {
          check()
          setFallback({ kind: 'device', message: MIC_MESSAGE, detail: (e as Error).message })
          narrate('p05-mic-error')
          set({ mic: 'error', subtitle: null, step: 'micError' })
          const choice = await new Promise<'retry' | 'skip'>((resolve) => {
            micChoiceRef.current = resolve
          })
          micChoiceRef.current = null
          check()
          setFallback(null)
          if (choice === 'skip') return false
        }
      }
      return true
    }

    /** 아이 차례 — 반짝 + 띵 → 녹음 (조용해지면 저절로 끝). 마이크 없이 넘겼으면 null */
    async function childTurn(limits: RecordLimits, step: string, scene = '06'): Promise<RecordResult | null> {
      if (!(await ensureMic())) return null
      // 게이지는 비운 채로 — 녹음이 새로 시작될 때마다 비운다
      resetGauge()
      set({ scene, subtitle: null, mic: 'live', step: `${step}:ding`, gauge: 0 })
      await playClip(DING_URL, 600).done
      check()
      await sleep(DING_TO_RECORD_MS)

      // ⚠️ 금지사항 6 — 녹음 전에 모든 소리를 멈추고, 끝날 때까지 잠근다
      stopAll()
      stopClips()
      muteClips(true)
      busyRef.current = true
      set({ step: `${step}:rec` })
      let result: RecordResult
      try {
        result = await recorder.record({ ...limits, onLevel })
      } finally {
        muteClips(false)
        resetWave()
      }
      check()
      if (result.end === 'cancel') throw new Stopped()
      // 키오스크 실기 확인용 — 녹음이 왜 · 언제 끝났나 (메인 로그 파일로 간다 · 2026-12-06). 받아쓴 글자 · 목소리는 남기지 않는다
      console.log(
        `[rec] ${step} 끝=${result.end} 길이 ${result.durationSec.toFixed(1)}s · 말소리 ${result.voiced ? `있음 (시작 ${((result.voiceStartMs ?? 0) / 1000).toFixed(1)}s · 가장 긴 쉼 ${(result.longestPauseMs / 1000).toFixed(1)}s)` : '없음'} · 가장 큰 소리 ${result.peakDb.toFixed(0)}dB · 바닥=${result.thresholds.floorDb === null ? '모름' : `${result.thresholds.floorDb.toFixed(0)}dB`} 기준=${result.thresholds.startDb.toFixed(0)}dB 크게=${result.thresholds.loudDb.toFixed(0)}dB`,
      )

      // 개발용 — 목소리 크기를 정해 버린다 (가짜 마이크는 늘 같은 소리라 갈래를 못 본다)
      switch (voiceForceRef.current) {
        case 'loud':
          return { ...result, voiced: true, peakDb: 0 }
        case 'quiet':
          return { ...result, voiced: true, peakDb: result.thresholds.loudDb - 10 }
        case 'silent':
          return { ...result, voiced: false, peakDb: FLOOR_DB }
        default:
          return result
      }
    }

    /** "준비 완료!" 연습 — 목소리 크기로만 (받아쓰기 · 저장 안 함) */
    async function practice(): Promise<'loud' | 'quiet' | 'silent'> {
      const r = await childTurn(WORD_LIMITS, 'practice')
      busyRef.current = false
      if (!r) return 'loud' // 마이크 없이 넘김 (개발용)
      if (!r.voiced) return 'silent'
      return r.peakDb >= r.thresholds.loudDb ? 'loud' : 'quiet'
    }

    /** 녹음 저장 → 받아쓰기. 시간 초과 · 실패는 통과로 본다 (cer 없음) */
    async function listenTo(result: RecordResult, at: At): Promise<Attempt> {
      // 말소리가 없었다 — 무음 (저장하지 않는다)
      if (!result.voiced || result.pcm.length === 0) return { silent: true }

      const lineParts = scenario.turns[at.turn].line.parts
      let wav: string
      try {
        const saved = await window.api.recording.saveWav({
          sessionId,
          lineIndex: at.turn,
          // 어절 순번은 만 4세처럼 구간이 여러 개일 때만 붙인다
          partIndex: lineParts.length > 1 ? at.part : undefined,
          retry: attemptsRef.current.length > 0,
          jobId: job,
          pcm: result.pcm.buffer as ArrayBuffer,
          sampleRate: result.sampleRate,
          dsp: DSP_OFF,
        })
        wav = saved.path
        savedRef.current.add(wav)
      } catch (e) {
        // 저장하지 못했으면 남길 녹음이 없다 — 무음과 같이 다룬다 (한 번 더 말할 기회를 준다)
        console.error('[P-05] 녹음 저장 실패', e)
        return { silent: true }
      }
      check()

      let deadlineId = 0
      const timeout = new Promise<'timeout'>((resolve) => {
        deadlineId = window.setTimeout(() => resolve('timeout'), STT_MAX_WAIT_MS)
        timersRef.current.add(deadlineId)
      })
      try {
        // 기본은 **실제 받아쓰기** (스토어 mockStt 'real' — 2026-12-02). 메인이 무음 검사 → 사이드카(faster-whisper)로 받아쓴다.
        // 'manual'은 개발용 — 사이드카 없이 다시 말하기 흐름을 보려고, 버튼(통과 / 실패 / 무음)으로 결과를 지어낸다.
        //   (전에는 'manual'이 기본이라, 버튼을 안 누르면 8초 뒤 받아쓰기 없이 넘어가 P-07 분석에 빈 글자가 들어갔다)
        const text = scenario.turns[at.turn].line.parts[at.part]?.text ?? ''
        if (useSession.getState().mockStt === 'manual') {
          const picked = await Promise.race([
            new Promise<MockSttOutcome>((resolve) => {
              pickRef.current = resolve
              setPickOpen(true)
            }),
            timeout,
          ])
          if (picked === 'timeout') return { wav, silent: false }
          if (picked === 'silent') return { wav, silent: true }
          // 지어낸 결과 — 통과: 목표 글자 그대로 / 실패: 받아쓴 글자 없음
          return picked === 'pass'
            ? { wav, silent: false, transcript: text, cer: 0 }
            : { wav, silent: false, transcript: '', cer: 1 }
        }

        const answer = await Promise.race([
          window.api.stt.transcribe({ wavPath: wav, targetText: text }).catch((e: unknown) => {
            console.error('[P-05] 받아쓰기 실패', e)
            return 'failed' as const
          }),
          timeout,
        ])
        if (answer === 'timeout' || answer === 'failed') return { wav, silent: false }
        return { wav, silent: answer.silent, transcript: answer.transcript, cer: answer.cer }
      } finally {
        window.clearTimeout(deadlineId)
        timersRef.current.delete(deadlineId)
        pickRef.current = null
        if (run.alive) setPickOpen(false)
      }
    }

    /** 문장(또는 어절) 녹음 한 번 — 띵 → 녹음 → "잘 듣고 있어요". 마이크 없이 넘겼으면 null */
    async function attempt(at: At): Promise<Attempt | null> {
      const r = await childTurn(LINE_LIMITS, `line${at.turn + 1}-${at.part + 1}`, turnScene('06', at.turn))
      if (!r) {
        busyRef.current = false
        return null
      }
      set({ mic: 'listening', step: `line${at.turn + 1}-${at.part + 1}:listening` })
      const shownAt = performance.now()
      try {
        const a = await listenTo(r, at)
        check()
        // "잘 듣고 있어요"는 최소 STT_MIN_SHOW_MS 는 보여 준다
        const rest = STT_MIN_SHOW_MS - (performance.now() - shownAt)
        if (rest > 0) await sleep(rest)
        return a
      } finally {
        busyRef.current = false
      }
    }

    /** 구간 마무리 — 더 나은 녹음만 남기고 세션에 적는다 */
    async function finishPart(at: At): Promise<void> {
      const attempts = attemptsRef.current
      attemptsRef.current = []
      const { keep, drop } = chooseAttempt(attempts)
      // 안 쓰는 녹음은 바로 지운다 (둘 다 무음이면 저장된 것이 없다)
      await Promise.all(
        drop.map(async (a) => {
          if (!a.wav) return
          savedRef.current.delete(a.wav)
          try {
            await window.api.recording.deleteWav(a.wav)
          } catch (e) {
            console.error('[P-05] 안 쓰는 녹음 삭제 실패', e)
          }
        }),
      )
      check()

      const line = scenario.turns[at.turn].line
      const text = line.parts[at.part]?.text ?? line.text
      const retried = attempts.length > 1
      const part: SpeechPart = keep
        ? { text, wav: keep.wav, transcript: keep.transcript, cer: keep.cer, retried }
        : { text, retried }
      const lines = speechRef.current.slice()
      lines[at.turn] = { line: line.text, parts: [...(lines[at.turn]?.parts ?? []), part] }
      speechRef.current = lines
      patch({ speech: lines })
    }

    // 레이어 그림(배경 · 인물)을 미리 재 둔다 — 처음 장면이 비지 않게 (오래 걸려도 2초까지만 기다린다)
    await Promise.race([preloadLayers(job), sleep(2_000)])
    check()
    // ── 대사 없는 첫 장면 '00' (있으면) — 둘이 이야기하다가 0.5초 뒤 아이를 돌아보며 인사 ──
    if (script.layered?.['00']) {
      set({ scene: '00', subtitle: null, step: 'opening' })
      await sleep(OPENING_MS)
    }

    // ── A · B · C — 인사 · 역할 · 임무 · 신호 설명 + 시범 ──
    set({ bar: { part: 'tutorial', done: 1 } })
    await say('01', L.hello, 'hello', LEAD)
    set({ bar: { part: 'tutorial', done: 2 } })
    await say('02', L.role, 'role', PARTNER)
    set({ bar: { part: 'tutorial', done: 3 } })
    // 임무 — 길면 자막 여러 개로 나뉜다 (진행 바는 한 칸 그대로)
    const mission = typeof L.mission === 'string' ? [{ text: L.mission }] : L.mission
    for (const [i, part] of mission.entries()) {
      // 나눈 자막 가운데 짝꿍이 말하는 문장이 있을 수 있다 (2026-11-28 우주비행사 ②)
      await say(part.scene ?? '03', part.text, mission.length > 1 ? `mission-${i + 1}` : 'mission', part.who === 'partner' ? PARTNER : LEAD)
    }
    set({ bar: { part: 'tutorial', done: 4 } })
    // 순서 약속 먼저(듣고 → 따라 말하기), 그다음에 언제 말하는지(띵) — 둘 다 장면 04 (2026-11-28).
    // 언제 말하는지는 말로 설명하지 않고 바로 들려준다 ("마이크가 반짝이고, 띵! 소리가 나면…" 문장은 뺐다 — 2026-11-28)
    await say('04', COMMON.rule, 'rule', LEAD)
    // 진짜 띵을 한 번 들려준다 — 마이크가 반짝이지만 녹음은 하지 않는다 (앞 대사 말풍선은 치운다)
    set({ mic: 'demo', step: 'signal:ding', subtitle: null })
    await playClip(DING_URL, 600).done
    check()
    await sleep(300)
    // 띵이 울리고 마이크가 빛나는 바로 그 모습을 가리켜 한 번 더 — 마이크는 빛나는 채로 (2026-11-28 사용자 지정)
    await say('04', COMMON.signalGo, 'signal-go', LEAD, false, 'demo')
    // 목소리 게이지 소개 (게이지가 있는 직업만) — 짝꿍 · 마이크 빛은 꺼진다 (2026-11-28 — 게이지를 볼 차례 · 진행 바는 그대로).
    // 문장마다 자막을 나눌 수 있다 — 목소리 파일 gauge-1 · gauge-2 …
    const gauge = L.gauge === undefined ? [] : typeof L.gauge === 'string' ? [L.gauge] : L.gauge
    for (const [i, text] of gauge.entries()) {
      await say('04-2', text, gauge.length > 1 ? `gauge-${i + 1}` : 'gauge', PARTNER)
    }
    set({ bar: { part: 'tutorial', done: 5 } })
    // 시범 — 아이 차례와 같은 모양으로 보여 준다 (2026-11-28):
    // "내가 먼저 해 볼게!" → 진짜 띵(마이크 반짝 · 말풍선 없음) → 짝꿍이 "준비 완료!"를 외친다(마이크는 빛나는 채로) → 게이지가 차오른다
    await say('04', COMMON.demo, 'demo-1', PARTNER)
    set({ mic: 'demo', step: 'demo:ding', subtitle: null, gauge: 0 })
    await playClip(DING_URL, 600).done
    check()
    await sleep(DING_TO_RECORD_MS)
    fillGauge(150, 600)
    await say('05', COMMON.practiceWord, 'demo-2', PARTNER, true, 'demo')

    // ── D · E — "준비 완료!" 연습 ──
    set({ progress: 'practice', big: { words: [COMMON.practiceWord], current: null }, bar: { part: 'tutorial', done: 6 } })
    // 그림을 대사마다 나눌 수 있다 (2026-11-29 사용자 지정 — 귀 기울이는 그림이 "이번엔 네 차례야!"부터 나오면 아이가 그때부터 말할 것 같아서):
    //   06-a "이번엔 네 차례야!" · 06-b 이끔이 들려주는 "준비 완료!" · 06 아이 차례(띵 · 녹음 — 문장 차례에는 "잘 듣고 있어요"까지). 06-a · 06-b 그림이 없으면 06 그대로
    await say(sceneOr('06-a', '06'), COMMON.practice, 'practice', LEAD)
    // 따라 할 말은 띵 바로 앞에 혼자 들려준다 — 실제 문장(소개 → 문장 → 띵)과 같은 모양 (2026-11-28)
    await say(sceneOr('06-b', '06'), COMMON.practiceWord, 'practice-word', LEAD)
    // 연습은 한 번만 — 작거나 무음이어도 다시 시키지 않는다 (2026-11-24 사용자 결정).
    // 반응만 하고 넘어간다: 작게 · 무음이면 캐릭터가 다시 보여 준다 — "내가 다시 해 볼게!" → 띵 → "준비 완료!" + 게이지 꽉 (redo — 2026-11-28)
    const voice = await practice()
    set({ bar: { part: 'tutorial', done: 7 } })
    if (voice === 'loud') await say('07', L.loud, 'loud', PARTNER)
    else if (voice === 'quiet') {
      // 문장마다 자막을 나눌 수 있다 — 목소리 파일 quiet-1 · quiet-2 … (2026-11-27 우주비행사)
      const quiet = typeof L.quiet === 'string' ? [L.quiet] : L.quiet
      // 둘째 자막부터는 그 직업에 08-b 장면이 있으면 그 장면으로 (2026-11-29 경찰관 — "너~무 멀리 있나 봐" 때 경찰서가 반짝)
      for (const [i, text] of quiet.entries()) {
        await say(i > 0 ? sceneOr('08-b', '08') : '08', text, quiet.length > 1 ? `quiet-${i + 1}` : 'quiet', PARTNER, true)
      }
      await redo('quiet', PARTNER, '05')
    }
    else {
      // 문장마다 자막을 나눌 수 있다 — 목소리 파일 silent-1 · silent-2 … (지금은 나눈 직업이 없다 — 한 문장이면 silent)
      const silent = typeof L.silent === 'string' ? [L.silent] : L.silent
      for (const [i, text] of silent.entries()) {
        await say('09', text, silent.length > 1 ? `silent-${i + 1}` : 'silent', LEAD, true)
      }
      // 외침 "준비 완료!"의 그림을 따로 둘 수 있다 — 09-b (2026-11-29 우주비행사: 대사는 귀 기울이는 그림 그대로 · 외칠 때만 입 벌린 그림). 없으면 09 그대로
      await redo('silent', script.silentRedoByPartner ? PARTNER : LEAD, sceneOr('09-b', '09'))
    }
    set({ big: null })

    // ── F1 · G · F2 — 문장 2개 ──
    let cheer = 0
    for (const turn of [0, 1] as const) {
      if (turn === 1) {
        set({ bar: { part: 'story', done: 3 } })
        // 움직임이 긴 장면이면 그 움직임이 끝날 때까지 머문다 — 로켓 발사 · 다가오는 순찰차 (LayeredScene.hold)
        await say('12', L.bridge, 'bridge', PARTNER)
      }

      const line = scenario.turns[turn].line
      // 문장 바 — 연습이 끝나면 비워지고 새로 시작한다 (문장 ① = 1칸 · 문장 ② = 4칸)
      set({ progress: turn, big: { words: [line.text], current: null }, bar: { part: 'story', done: turn === 0 ? 1 : 4 } })
      // 소개 대사("첫 번째 신호! …")는 곧 들려줄 문장의 그림에서 말한다 — 만 6세 이상의 b 장면(10b · 13b)이면 그 그림
      // (2026-11-29 경찰관 · 사용자 지정: 소개 대사부터 문장 그림 — 전에는 만 6세 이상도 소개 대사는 10 · 13이었다).
      // 소개 대사의 그림을 따로 둘 수도 있다 — 10-a · 13-a (06-a와 같은 방식 · 지금은 아이돌 10-a만 쓴다 — 경찰관이 2026-11-29 잠깐 썼다가 뺐다)
      const demoScene = lineScene(job, turn, older)
      await say(sceneOr(turn === 0 ? '10-a' : '13-a', demoScene), COMMON.intro[turn], `intro${turn + 1}`, LEAD)

      // 구간은 늘 하나(문장 전체)다 — 구간 모양은 녹음 · 리포트 데이터와 맞추려고 그대로 둔다
      for (let p = 0; p < line.parts.length; p++) {
        const at: At = { turn, part: p }
        const text = line.parts[p]!.text
        // 문장 목소리 파일 — 나이마다 문장이 다르다: line1-4 · line1-5 · line1-6
        const key = `line${turn + 1}-${ageGroup === '6+' ? '6' : ageGroup}`

        attemptsRef.current = []
        await say(demoScene, text, key, LEAD)
        const first = await attempt(at)
        if (first) attemptsRef.current.push(first)

        // 첫 녹음이 통과하지 못했으면 다시 말하기 — 구간마다 1번만. 무음도 통과 못 함이다
        if (first && !passes(first)) {
          // 문장마다 자막을 나눌 수 있다 — 목소리 파일 retry-1 · retry-2 … (2026-11-30 경찰관 — 한 문장이면 retry)
          const retry = typeof L.retry === 'string' ? [L.retry] : L.retry
          for (const [i, words] of retry.entries()) {
            await say(turnScene('11', turn), words, retry.length > 1 ? `retry-${i + 1}` : 'retry', PARTNER)
          }
          await say(turnScene('11', turn), COMMON.retryLead, 'retry-lead', LEAD)
          await say(demoScene, text, key, LEAD)
          const second = await attempt(at)
          if (second) attemptsRef.current.push(second)
        }
        await finishPart(at)
      }

      const n = cheer++ % COMMON.cheers.length
      set({ bar: { part: 'story', done: turn === 0 ? 2 : 5 } })
      await say(turnScene('07', turn), COMMON.cheers[n]!, `cheer${n + 1}`, PARTNER)
      set({ big: null })
    }

    // ── I — 마무리 → P-06 ──
    set({ bar: { part: 'story', done: 6 } })
    // 문장마다 자막을 나눌 수 있다 — 목소리 파일 outro-1 · outro-2 … (2026-11-27 우주비행사)
    const outro = typeof L.outro === 'string' ? [L.outro] : L.outro
    for (const [i, text] of outro.entries()) {
      // 나눈 자막은 첫 문장만 둘이 같이, 그다음은 이끔 혼자 (2026-11-28 사용자 지정 — 우주비행사 "이제 … 사진을 찍으러 가자!"는 여자아이만)
      await say('14', text, outro.length > 1 ? `outro-${i + 1}` : 'outro', i === 0 ? 'both' : LEAD)
    }
    set({ step: 'leaving' })
    next()
  }

  useEffect(() => {
    const run = { alive: true }
    runRef.current = run
    // 이 화면은 늘 빈 기록에서 시작한다 — 손님 흐름에서는 들어올 때 speech가 비어 있다 ([뒤로]는 leave()가 지운다).
    // 개발용 띠로 P-05에 다시 들어오면 지난번 speech가 남아 있는데, 새 녹음이 같은 파일 이름을 덮어쓴다. 그대로면
    // 문장을 다 고르기 전에 넘어갔을 때 "지난번 기록 + 고르기 전의 새 녹음"이 남긴 녹음으로 서버에 나간다 (2026-12-03 —
    // 서버로는 회차 기록에 적힌 녹음만 보낸다 · main/reportAudio.ts). 비워 두면 고르지 않은 문장은 녹음이 안 나간다
    if (useSession.getState().session.speech) patch({ speech: undefined })
    preloadScenes(job)
    flow(run).catch((e: unknown) => {
      if (!(e instanceof Stopped)) console.error('[P-05] 흐름 오류', e)
    })
    return stopFlow
    // 직업 · 연령은 이 화면에 있는 동안 바뀌지 않는다 — 한 번만 돈다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** [← 뒤로] → P-04 [직업 선택]. 그때까지의 녹음은 지운다. 녹음 · 받아쓰기 중에는 받지 않는다 */
  function leave(): void {
    if (justChangedScreen() || busyRef.current) return
    stopFlow()
    setFallback(null)
    for (const path of savedRef.current) {
      void window.api.recording.deleteWav(path).catch(() => undefined)
    }
    savedRef.current.clear()
    speechRef.current = []
    patch({ speech: undefined })
    back()
  }

  function pick(outcome: MockSttOutcome): void {
    const resolve = pickRef.current
    pickRef.current = null
    setPickOpen(false)
    resolve?.(outcome)
  }

  function micChoice(choice: 'retry' | 'skip'): void {
    micChoiceRef.current?.(choice)
  }

  // ── 그림 아래 큰 글씨 — 한 줄에 들어가게 글자 크기를 줄인다 ──
  const bigKey = view.big ? view.big.words.join(' ') : ''
  useLayoutEffect(() => {
    const el = lineRef.current
    if (!el) return
    el.style.fontSize = ''
    if (!bigKey) return
    const room = el.clientWidth
    const need = el.scrollWidth
    if (need > room) {
      const base = parseFloat(getComputedStyle(el).fontSize)
      el.style.fontSize = `${Math.floor(base * (room / need) * 0.98)}px`
    }
  }, [bigKey])

  const { title } = script
  const busy = view.mic === 'live' || view.mic === 'listening'

  return (
    <Screen id="P-05" designed>
      <div className="p05" data-step={view.step} data-mic={view.mic}>
        <Stage background={skyUrl}>
          <img className="p05-logo" src={logoEnUrl} alt="MY DREAM VOICE" draggable={false} />

          <BackButton onClick={leave} disabled={busy} />

          <img className="p05-star" src={starYellowUrl} alt="" draggable={false} />

          <h1 className="p05-title">
            {title.before}
            <span className="p05-title__em">
              <TitleMark />
              <span className="p05-title__text">{title.em}</span>
            </span>
            {title.after}
          </h1>
          <p className="p05-sub">먼저 듣고, 따라 말해 봐요</p>

          <section className="p05-card" data-big={view.big ? 'true' : 'false'}>
            <span className="p05-chip">{jobLabel(job)}</span>
            <ProgressDots progress={view.progress} />

            <div
              className="p05-frame"
              data-gauge={SCRIPTS[job].layered?.[view.scene]?.gauge !== undefined ? 'true' : undefined}
            >
              <LiveGauge.Provider value={view.gauge}>
                <SceneFrame job={job} scene={view.scene} />
              </LiveGauge.Provider>
              <StepBar bar={view.bar} />
              {view.subtitle && (
                <SpeechBubble
                  key={view.step}
                  text={view.subtitle}
                  who={view.who}
                  cast={SCRIPTS[job].layered?.[view.scene]?.cast}
                  talk={SCRIPTS[job].layered?.[view.scene]?.talk ?? SCRIPTS[job].talk?.[view.scene]}
                  from={SCRIPTS[job].layered?.[view.scene]?.talkFrom}
                />
              )}
            </div>

            <p className="p05-line" ref={lineRef} aria-live="polite">
              {view.big && <BigLine big={view.big} />}
            </p>
          </section>

          <MicPill state={view.mic} micRef={micRef} onRetry={() => micChoice('retry')} />
        </Stage>

        {/* 개발용 — 손님 화면에는 없다. ⚠️ 인식률 · 받아쓴 글자 · 목소리 크기 숫자는 여기에도 띄우지 않는다 */}
        <div className="p05-dev">
          <DevStrip label={`P-05 · ${view.step}`}>
            <button
              className={`btn btn--sm${paused ? ' btn--primary' : ''}`}
              onClick={() => {
                pausedRef.current = !pausedRef.current
                setPaused(pausedRef.current)
                if (!pausedRef.current) {
                  resumeRef.current?.()
                  resumeRef.current = null
                }
              }}
            >
              {paused ? '▶ 계속' : '⏸ 일시정지'}
            </button>
            <span>목소리:</span>
            {(['auto', 'loud', 'quiet', 'silent'] as const).map((v) => (
              <button
                key={v}
                className={`btn btn--sm${voiceForce === v ? ' btn--primary' : ''}`}
                onClick={() => setVoiceForce(v)}
              >
                {VOICE_FORCE_LABEL[v]}
              </button>
            ))}
            <span>· 받아쓰기 mock: {mockStt}</span>
            {pickOpen && (
              <>
                <button className="btn btn--sm" onClick={() => pick('pass')}>
                  통과
                </button>
                <button className="btn btn--sm" onClick={() => pick('fail')}>
                  실패
                </button>
                <button className="btn btn--sm" onClick={() => pick('silent')}>
                  무음
                </button>
              </>
            )}
            {view.mic === 'error' && (
              <button className="btn btn--sm" onClick={() => micChoice('skip')}>
                녹음 없이 넘기기
              </button>
            )}
          </DevStrip>
        </div>
      </div>
    </Screen>
  )
}

const VOICE_FORCE_LABEL: Record<VoiceForce, string> = {
  auto: '실제',
  loud: '크게',
  quiet: '작게',
  silent: '무음',
}

/** 제목의 강조 낱말 밑에 깔리는 분홍 붓질 — P-03 · P-04 제목과 같은 그림 */
function TitleMark(): ReactNode {
  return (
    <svg className="p05-title__mark" viewBox="0 0 290 56" aria-hidden="true" focusable="false">
      <path d="M7 31C8 18 17 9 32 8L262 2c14-.5 23 6 23 17 0 13-9 24-22 25L150 45 44 52C20 53 6 45 7 31Z" />
    </svg>
  )
}

/** 그림 칸 아래 진행 바 — 칸 수 = 그 부분의 단계 수. 튜토리얼에서 문장으로 넘어가면 key가 바뀌어 비워진 채 새로 그려진다 */
function StepBar({ bar }: { bar: Bar }): ReactNode {
  const total = BAR_STEPS[bar.part]
  return (
    <div className="p05-bar" key={bar.part} data-part={bar.part} aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <i key={i} data-on={i < bar.done} />
      ))}
    </div>
  )
}

/** 오른쪽 위 진행 — 점 2개 + "문장 1 / 2" (연습 동안은 "연습") */
function ProgressDots({ progress }: { progress: Progress }): ReactNode {
  const done = progress === 'practice' ? 0 : progress + 1
  return (
    <div className="p05-progress">
      <span className="p05-progress__dots" aria-hidden="true">
        <i data-on={done >= 1} />
        <i data-on={done >= 2} />
      </span>
      <span className="p05-progress__label">
        {progress === 'practice' ? '연습' : `문장 ${progress + 1} / 2`}
      </span>
    </div>
  )
}

/**
 * 장면 그림 — 바뀔 때 옆으로 넘어간다 (새 그림이 오른쪽에서 들어오고, 앞 그림은 왼쪽으로 나간다).
 * 그림 파일이 없으면 장면 번호 + 장면 설명을 적은 임시 판.
 */
/** 넘기기 단위 — 레이어 장면은 배경, 그 밖은 장면 번호. 같으면 넘기지 않고 그 자리에서 바꾼다 */
function slideKey(job: JobId, scene: string): string {
  const bg = SCRIPTS[job].layered?.[scene]?.bg
  return bg ? `bg:${bg}` : `scene:${scene}`
}

/** 아이 차례에 마이크 소리를 따라 차오른 게이지 높이 — 레이어 장면의 게이지가 읽는다 (없으면 장면에 정해 둔 높이) */
const LiveGauge = createContext<number | undefined>(undefined)

/** 게이지를 다시 그리는 최소 높이 차 */
const GAUGE_STEP = 0.02

function SceneFrame({ job, scene }: { job: JobId; scene: string }): ReactNode {
  const [layers, setLayers] = useState([{ scene, key: slideKey(job, scene), n: 0 }])

  useEffect(() => {
    setLayers((ls) => {
      const last = ls[ls.length - 1]!
      if (last.scene === scene) return ls
      const key = slideKey(job, scene)
      // 같은 배경 — 넘기지 않고 인물 포즈만 바꾼다
      if (last.key === key) return [...ls.slice(0, -1), { ...last, scene }]
      return [last, { scene, key, n: last.n + 1 }]
    })
  }, [job, scene])

  useEffect(() => {
    if (layers.length < 2) return
    const id = window.setTimeout(() => setLayers((ls) => ls.slice(-1)), 560)
    return () => window.clearTimeout(id)
  }, [layers])

  return (
    <div className="p05-scene">
      {layers.map((layer, i) => (
        <SceneArt
          key={layer.n}
          job={job}
          scene={layer.scene}
          motion={layers.length > 1 ? (i === 0 ? 'leave' : 'enter') : undefined}
        />
      ))}
    </div>
  )
}

function SceneArt({
  job,
  scene,
  motion,
}: {
  job: JobId
  scene: string
  motion?: 'enter' | 'leave'
}): ReactNode {
  const id = sceneId(job, scene)
  const layered = SCRIPTS[job].layered?.[scene]
  if (layered) return <LayeredArt job={job} id={id} def={layered} motion={motion} />
  return <FlatArt job={job} scene={scene} id={id} motion={motion} />
}

/** 장면 그림 한 장(꽉 찬 그림 · 튀어나오는 그림) 또는 임시 판 */
function FlatArt({
  job,
  scene,
  id,
  motion,
}: {
  job: JobId
  scene: string
  id: string
  motion?: 'enter' | 'leave'
}): ReactNode {
  const url = sceneUrl(job, id)
  const className = `p05-scene__art${motion ? ` is-${motion}` : ''}`
  // 그림 안 판의 자리 — undefined = 재는 중 · null = 꽉 찬 그림
  const [panel, setPanel] = useState<ScenePanel | null | undefined>(() =>
    url ? panelOf(url) : null,
  )

  useEffect(() => {
    if (!url || panel !== undefined) return
    let alive = true
    measurePanel(url)
      .then((p) => {
        if (alive) setPanel(p)
      })
      .catch(() => {
        if (alive) setPanel(null)
      })
    return () => {
      alive = false
    }
  }, [url, panel])

  if (url && panel) {
    // 튀어나오는 그림 — 판을 그림 칸에 맞춘다. 판 위로 튀어나온 머리 · 로켓 끝은 칸 위(흰 카드 안)로 보이고,
    // 판이 칸(3.1 : 1)보다 높으면 아래가 잘린다
    const k = FRAME_W / (panel.right - panel.left)
    return (
      <img
        className={`${className} p05-scene__art--pop`}
        src={url}
        alt=""
        draggable={false}
        data-scene={id}
        style={{ left: -panel.left * k, top: -panel.top * k, width: panel.width * k }}
      />
    )
  }
  if (url && panel === null) {
    return <img className={className} src={url} alt="" draggable={false} data-scene={id} />
  }
  // 판을 재는 동안 (처음 한 번 · 아주 잠깐) — 빈 자리
  if (url) return <span className={className} data-scene={id} />
  return (
    <div className={`${className} p05-scene__ph`} data-scene={id} data-job={job}>
      <strong className="p05-scene__id">{id}</strong>
      <span className="p05-scene__desc">{SCRIPTS[job].scenes[scene] ?? ''}</span>
      <span className="p05-scene__tag">임시 판 · 그림이 오면 바뀝니다</span>
    </div>
  )
}

/**
 * 레이어 장면 — 배경 판을 그림 칸에 맞추고(튀어나오는 그림과 같은 방식), 그 판 위에 두 아이를 세운다.
 * 인물은 헬멧 가운데 · 발끝을 기준으로 놓아, 포즈마다 그림 캔버스가 달라도 같은 자리 · 같은 키로 선다.
 */
function LayeredArt({
  job,
  id,
  def,
  motion,
}: {
  job: JobId
  id: string
  def: LayeredScene
  motion?: 'enter' | 'leave'
}): ReactNode {
  const bgUrl = layerUrl(job, def.bg)
  const [panel, setPanel] = useState<ScenePanel | null | undefined>(() =>
    bgUrl ? panelOf(bgUrl) : null,
  )

  useEffect(() => {
    if (!bgUrl || panel !== undefined) return
    let alive = true
    measurePanel(bgUrl)
      .then((p) => {
        if (alive) setPanel(p)
      })
      .catch(() => {
        if (alive) setPanel(null)
      })
    return () => {
      alive = false
    }
  }, [bgUrl, panel])

  const liveGauge = useContext(LiveGauge)

  const className = `p05-scene__art p05-scene__art--layered${motion ? ` is-${motion}` : ''}`
  if (!bgUrl || !panel) return <span className={className} data-scene={id} />

  const k = FRAME_W / (panel.right - panel.left)
  const panelH = (panel.bottom - panel.top) * k
  return (
    <div className={className} data-scene={id} data-mic-on={def.micOn ? 'true' : undefined}>
      <img
        className="p05-layer-bg"
        src={bgUrl}
        alt=""
        draggable={false}
        style={{ left: -panel.left * k, top: -panel.top * k, width: panel.width * k }}
      />
      {def.flight && <Flight job={job} flight={def.flight} bgUrl={bgUrl} panel={panel} k={k} />}
      <Props job={job} props={def.props ?? NO_PROPS} panel={panel} k={k} />
      {def.confetti && <Confetti job={job} layer="soft" bgUrl={bgUrl} panel={panel} k={k} />}
      {def.confetti && <Confetti job={job} layer="sharp" bgUrl={bgUrl} panel={panel} k={k} />}
      <Sprite
        url={def.girl && layerUrl(job, def.girl)}
        cx={def.cast?.girl ?? CAST_CX.girl}
        scale={def.scale?.girl ?? 1}
        feet={def.feet ?? FEET}
        panelH={panelH}
        who="girl"
        soft={!!def.pair}
      />
      <Sprite
        url={def.boy && layerUrl(job, def.boy)}
        cx={def.cast?.boy ?? CAST_CX.boy}
        scale={def.scale?.boy ?? 1}
        feet={def.feet ?? FEET}
        panelH={panelH}
        who="boy"
        soft={!!def.pair}
      />
      {/* 두 아이가 한 그림에 같이 있는 포즈 (경찰관 P-07 하이파이브) — 따로 선 두 아이와 스르르 겹쳐 바뀐다 */}
      <Sprite
        url={def.pair && layerUrl(job, def.pair)}
        cx={def.cast?.pair ?? 0.5}
        scale={def.scale?.pair ?? 1}
        feet={def.feet ?? FEET}
        panelH={panelH}
        who="pair"
        soft
      />
      {def.hearts && (
        <Hearts
          job={job}
          y={def.hearts.y * panelH}
          girl={(def.cast?.girl ?? CAST_CX.girl) * FRAME_W}
          boy={(def.cast?.boy ?? CAST_CX.boy) * FRAME_W}
          panelH={panelH}
          scatter={def.hearts.scatter}
        />
      )}
      {def.burst && <Burst job={job} burst={def.burst} panel={panel} k={k} />}
      {def.launch && <Launch job={job} launch={def.launch} panel={panel} k={k} />}
      {def.gauge !== undefined && (
        <VoiceGauge
          level={liveGauge ?? def.gauge}
          shine={def.gaugeShine}
          style={
            def.gaugeBox && {
              left: (def.gaugeBox.cx - def.gaugeBox.w / 2 - panel.left) * k,
              top: (def.gaugeBox.top - panel.top) * k,
              width: def.gaugeBox.w * k,
              height: (def.gaugeBox.bottom - def.gaugeBox.top) * k,
              right: 'auto',
              bottom: 'auto',
            }
          }
        />
      )}
    </div>
  )
}

const NO_PROPS: readonly SceneProp[] = []

/** 하이파이브 선 — 손끝에서 바깥으로 뻗는 방향 (위가 0° · 2026-11-27 A-07 시안처럼 부채꼴 셋) */
const BURST_RAYS = [-30, 0, 30] as const

/** 하이파이브 별 — 손끝에서의 방향 · 거리 · 크기(효과 폭 대비) · 튀어나오는 순서. 가운데 큰 별이 먼저 땽! */
const BURST_STARS = [
  { a: 0, r: 0.45, s: 0.28, delay: 0 },
  { a: -38, r: 0.37, s: 0.16, delay: 0.09 },
  { a: 38, r: 0.37, s: 0.16, delay: 0.18 },
] as const

/**
 * 하이파이브 효과 (2026-11-27 A-07) — 마주친 손끝(아래 가운데)에서 금빛 선 세 개가 뽀오옹 뻗고, 이어서 별이 땽! 튀어나와 반짝인다.
 * 인물 앞에 놓인다. 선은 SVG로 그리고(앱이 그림), 별은 그림 `prop-sparkle` (없으면 선만). 타이밍은 p05.css
 */
/** 발사 연기 덩어리 — 발밑 가운데에서 양옆으로 퍼진다 (x · y: 퍼지는 거리 · 로켓 폭 대비 / s: 크기 · 로켓 폭 대비 / d: 나오는 때 초) */
const LAUNCH_PUFFS = [
  { x: -0.95, y: -0.06, s: 0.62, d: 0.55 },
  { x: 0.95, y: -0.04, s: 0.58, d: 0.62 },
  { x: -1.45, y: 0.04, s: 0.46, d: 0.75 },
  { x: 1.42, y: 0.06, s: 0.5, d: 0.82 },
] as const

/**
 * 로켓 발사 (2026-11-27 A-12) — 판 가운데 큰 로켓. 둥근 창은 투명해서 그 뒤의 창 안(어두운 보라) · 두 아이가 보인다.
 * 덜덜 → 불꽃(두 장을 번갈아 일렁임) · 발밑 연기 → 위로 날아간다. 연기는 땅에 남는다. 타이밍은 p05.css
 * 로켓은 흰 카드 위 끝에서 잘린다 (2026-11-28 — 카드 밖 제목 · 안내 글자를 덮지 않게): 상자 위 끝 자리(--launch-top)를 CSS에 넘긴다
 * 자리는 로켓 그림(prop-launch-rocket 1100 × 1249) 기준 %: 창 가운데 50.3% · 51.2% · 분사구 아래 끝 97%
 */
function Launch({
  job,
  launch,
  panel,
  k,
}: {
  job: JobId
  launch: NonNullable<LayeredScene['launch']>
  panel: ScenePanel
  k: number
}): ReactNode {
  const rocket = layerUrl(job, 'prop-launch-rocket')
  if (!rocket) return null
  const kids = layerUrl(job, 'prop-launch-kids')
  const flame1 = layerUrl(job, 'prop-launch-flame-1')
  const flame2 = layerUrl(job, 'prop-launch-flame-2')
  const smoke = layerUrl(job, 'prop-launch-smoke')
  const puff = layerUrl(job, 'prop-launch-puff')
  const w = launch.w * k
  const top = (launch.cy - panel.top) * k
  return (
    <span
      className="p05-launch"
      style={
        {
          left: (launch.cx - panel.left) * k,
          top,
          width: w,
          // 상자(로켓 그림 1100 × 1249) 위 끝 — 그림 칸 위 끝에서 잰 자리 (상자는 가운데 맞춤이라 top − 높이 ÷ 2)
          '--launch-top': `${top - (w * 1249) / 1100 / 2}px`,
        } as CSSProperties
      }
    >
      <span className="p05-launch__lift">
        {flame1 && <img className="p05-launch__flame" src={flame1} alt="" draggable={false} />}
        {flame2 && <img className="p05-launch__flame p05-launch__flame--b" src={flame2} alt="" draggable={false} />}
        <span className="p05-launch__inside" aria-hidden="true" />
        {kids && <img className="p05-launch__kids" src={kids} alt="" draggable={false} />}
        <img className="p05-launch__rocket" src={rocket} alt="" draggable={false} />
      </span>
      {/* 연기는 땅에 남는다 — 로켓 앞(발밑을 덮는다) */}
      <span className="p05-launch__ground" aria-hidden="true">
        {smoke && <img className="p05-launch__smoke" src={smoke} alt="" draggable={false} style={{ width: w * 1.8 }} />}
        {puff &&
          LAUNCH_PUFFS.map((f, i) => (
            <img
              key={i}
              className="p05-launch__puff"
              src={puff}
              alt=""
              draggable={false}
              style={
                {
                  width: w * f.s,
                  '--tx': `${(f.x / f.s) * 100}%`,
                  '--ty': `${(f.y / f.s) * 100}%`,
                  animationDelay: `${f.d}s`,
                } as CSSProperties
              }
            />
          ))}
      </span>
    </span>
  )
}

/** 새 별이 다가와 멈추는 자리 · 크기 (배경 그림 픽셀 — 오른쪽 끝 하늘) */
const FLIGHT_STAR = { cx: 1740, cy: 255, w: 190 } as const

/**
 * 우주 비행 (2026-11-27 A-13) — 별 배경(prop-space-tile)을 세 장 이어 붙여 왼쪽으로 끝없이 흘려보내고, 그 앞에 눕힌 로켓을 띄운다.
 *   · 별 배경은 배경 판 모양대로 자른다 (배경 그림을 마스크로 — 둥근 모서리가 딱 맞는다)
 *   · 로켓은 발사 장면의 그림을 90° 눕힌 것 — 창 안의 두 아이만 다시 똑바로 세운다 · 불꽃은 뒤(왼쪽)로
 *   · star면 오른쪽 끝에서 무지갯빛 새 별이 다가와 멈춘다
 * 같은 배경(bg-space)의 장면끼리는 이 컴포넌트가 그대로 남아 별이 끊기지 않고 흐른다
 */
function Flight({
  job,
  flight,
  bgUrl,
  panel,
  k,
}: {
  job: JobId
  flight: NonNullable<LayeredScene['flight']>
  bgUrl: string
  panel: ScenePanel
  k: number
}): ReactNode {
  const tile = layerUrl(job, 'prop-space-tile')
  const rocket = layerUrl(job, 'prop-launch-rocket')
  const kids = layerUrl(job, 'prop-launch-kids')
  const flame1 = layerUrl(job, 'prop-launch-flame-1')
  const flame2 = layerUrl(job, 'prop-launch-flame-2')
  const star = layerUrl(job, 'prop-star-rainbow')
  const mask = `url("${bgUrl}")`
  const { ship } = flight
  return (
    <>
      {tile && (
        <span
          className="p05-flight__sky"
          aria-hidden="true"
          style={{
            left: -panel.left * k,
            top: -panel.top * k,
            width: panel.width * k,
            height: panel.height * k,
            maskImage: mask,
            WebkitMaskImage: mask,
          }}
        >
          <span className="p05-flight__stars" style={{ top: panel.top * k, height: (panel.bottom - panel.top) * k }}>
            <img src={tile} alt="" draggable={false} />
            <img src={tile} alt="" draggable={false} />
            <img src={tile} alt="" draggable={false} />
          </span>
        </span>
      )}
      {flight.star && star && (
        <span
          className="p05-flight__star"
          aria-hidden="true"
          style={{
            left: (FLIGHT_STAR.cx - panel.left) * k,
            top: (FLIGHT_STAR.cy - panel.top) * k,
            width: FLIGHT_STAR.w * k,
          }}
        >
          <img src={star} alt="" draggable={false} />
        </span>
      )}
      {ship && rocket && (
        <span
          className="p05-flight__ship"
          style={{ left: (ship.cx - panel.left) * k, top: (ship.cy - panel.top) * k, width: ship.w * k }}
        >
          <span className="p05-flight__bob">
            {/* 세로로 선 로켓을 통째로 90° 눕힌다 — 안의 자리는 발사 장면과 같은 % */}
            <span className="p05-flight__turn">
              {flame1 && <img className="p05-flight__flame" src={flame1} alt="" draggable={false} />}
              {flame2 && <img className="p05-flight__flame p05-flight__flame--b" src={flame2} alt="" draggable={false} />}
              <span className="p05-launch__inside" aria-hidden="true" />
              {kids && <img className="p05-flight__kids" src={kids} alt="" draggable={false} />}
              <img className="p05-flight__rocket" src={rocket} alt="" draggable={false} />
            </span>
          </span>
        </span>
      )}
    </>
  )
}

/**
 * 손 하트에서 떠오르는 하트 (2026-12-01 아이돌 S-13) — 두 아이의 손 하트 자리에서 하트가 하나씩 차례로 나와
 * 커지며 둥실둥실 위로 떠오르다 사라진다 (되풀이). 자리 · 크기 · 흔들림은 아래 표 (가로 dx는 판 폭 대비 · 크기 size는 판 높이 대비 · 몇 초 뒤 delay)
 */
// 얼굴을 가리지 않게 모두 바깥쪽(여자아이는 오른쪽 · 남자아이는 왼쪽)으로 비스듬히 떠오른다 (drift · rise도 판 높이 대비)
const HEARTS: readonly { who: 'girl' | 'boy'; dx: number; size: number; delay: number; drift: number; rise: number; spin: number }[] = [
  { who: 'girl', dx: 0.02, size: 0.1, delay: 0, drift: 0.26, rise: 0.3, spin: 16 },
  { who: 'boy', dx: -0.02, size: 0.1, delay: 0.45, drift: -0.26, rise: 0.3, spin: -16 },
  { who: 'girl', dx: 0.015, size: 0.07, delay: 0.9, drift: 0.16, rise: 0.38, spin: 10 },
  { who: 'boy', dx: -0.015, size: 0.08, delay: 1.35, drift: -0.17, rise: 0.36, spin: -10 },
  { who: 'girl', dx: 0.025, size: 0.085, delay: 1.8, drift: 0.32, rise: 0.22, spin: 22 },
  { who: 'boy', dx: -0.025, size: 0.085, delay: 2.25, drift: -0.32, rise: 0.22, spin: -22 },
]

// 판 여기저기서 도다다닥 (크리에이터 C-13 · 사용자 지정) — x는 판 폭 대비 · y는 판 높이 대비 자리. 0.13초 간격으로 차례차례 톡톡 뜨고
// 조금만 떠올랐다 사라진다 (한 바퀴 1.7초 — CSS p05-hearts__heart--pop). 두 아이 얼굴(가로 0.36 · 0.595 언저리)은 비켜 둔다
const HEARTS_SCATTER: readonly { x: number; y: number; size: number; delay: number; drift: number; rise: number; spin: number }[] = [
  { x: 0.13, y: 0.32, size: 0.08, delay: 0, drift: -0.02, rise: 0.12, spin: -14 },
  { x: 0.8, y: 0.26, size: 0.09, delay: 0.13, drift: 0.02, rise: 0.12, spin: 14 },
  { x: 0.48, y: 0.18, size: 0.07, delay: 0.26, drift: 0, rise: 0.1, spin: 8 },
  { x: 0.24, y: 0.6, size: 0.07, delay: 0.39, drift: -0.02, rise: 0.12, spin: -10 },
  { x: 0.7, y: 0.55, size: 0.08, delay: 0.52, drift: 0.02, rise: 0.12, spin: 12 },
  { x: 0.9, y: 0.5, size: 0.07, delay: 0.65, drift: 0.02, rise: 0.1, spin: 18 },
  { x: 0.08, y: 0.55, size: 0.07, delay: 0.78, drift: -0.02, rise: 0.1, spin: -18 },
  { x: 0.47, y: 0.5, size: 0.075, delay: 0.91, drift: 0.01, rise: 0.12, spin: -8 },
  { x: 0.27, y: 0.2, size: 0.075, delay: 1.04, drift: -0.01, rise: 0.1, spin: -12 },
  { x: 0.68, y: 0.2, size: 0.075, delay: 1.17, drift: 0.01, rise: 0.1, spin: 10 },
  { x: 0.85, y: 0.72, size: 0.065, delay: 1.3, drift: 0.02, rise: 0.1, spin: 16 },
  { x: 0.17, y: 0.75, size: 0.065, delay: 1.43, drift: -0.02, rise: 0.1, spin: -16 },
]

function Hearts({
  job,
  y,
  girl,
  boy,
  panelH,
  scatter = false,
}: {
  job: JobId
  /** 하트가 나오는 높이 · 두 아이의 가로 자리 (판 기준 px) */
  y: number
  girl: number
  boy: number
  panelH: number
  /** 판 여기저기서 도다다닥 뜨기 (HEARTS_SCATTER) — 두 아이 자리 · y는 쓰지 않는다 */
  scatter?: boolean
}): ReactNode {
  const url = layerUrl(job, 'prop-heart')
  if (!url) return null
  if (scatter) {
    return (
      <span className="p05-hearts" aria-hidden="true">
        {HEARTS_SCATTER.map((h, i) => (
          <img
            key={i}
            className="p05-hearts__heart p05-hearts__heart--pop"
            src={url}
            alt=""
            draggable={false}
            style={
              {
                left: h.x * FRAME_W,
                top: h.y * panelH,
                width: h.size * panelH,
                animationDelay: `${h.delay}s`,
                '--drift': `${h.drift * panelH}px`,
                '--rise': `${-h.rise * panelH}px`,
                '--spin': `${h.spin}deg`,
              } as CSSProperties
            }
          />
        ))}
      </span>
    )
  }
  return (
    <span className="p05-hearts" aria-hidden="true">
      {HEARTS.map((h, i) => (
        <img
          key={i}
          className="p05-hearts__heart"
          src={url}
          alt=""
          draggable={false}
          style={
            {
              left: (h.who === 'girl' ? girl : boy) + h.dx * FRAME_W,
              top: y,
              width: h.size * panelH,
              animationDelay: `${h.delay}s`,
              '--drift': `${h.drift * panelH}px`,
              '--rise': `${-h.rise * panelH}px`,
              '--spin': `${h.spin}deg`,
            } as CSSProperties
          }
        />
      ))}
    </span>
  )
}

/**
 * 쏟아지는 꽃가루 (2026-12-01 아이돌 S-14) — 꽃가루 그림을 세로로 이어 붙여 위에서 아래로 끝없이 흘린다.
 * soft = 흐린 큰 꽃가루(prop-confetti-soft · 더 빨리 — 가까이서 떨어지는 느낌) · sharp = 또렷한 꽃가루(prop-confetti) — 둘 다 인물 뒤
 * (인물 앞에 두면 흐린 큰 조각이 얼굴을 가린다 · 2026-12-01 화면 확인).
 * 배경 그림 자체를 가림막(mask)으로 써서 판 모양(둥근 모서리) 안에서만 보인다
 */
/** 꽃가루 그림의 세로 : 가로 (prop-confetti 1500×620 · prop-confetti-soft 1951×806) */
const CONFETTI_SHEET = 0.413

function Confetti({
  job,
  layer,
  bgUrl,
  panel,
  k,
}: {
  job: JobId
  layer: 'soft' | 'sharp'
  bgUrl: string
  panel: ScenePanel
  k: number
}): ReactNode {
  const url = layerUrl(job, layer === 'sharp' ? 'prop-confetti' : 'prop-confetti-soft')
  if (!url) return null
  const mask = `url("${bgUrl}")`
  return (
    <span
      className={`p05-confetti p05-confetti--${layer}`}
      aria-hidden="true"
      style={{
        height: (panel.bottom - panel.top) * k,
        // 판 폭에 맞춘 꽃가루 그림 한 장의 높이 (두 그림 모두 가로 : 세로 = 1 : 0.413)
        ['--sheet' as string]: `${FRAME_W * CONFETTI_SHEET}px`,
        maskImage: mask,
        WebkitMaskImage: mask,
        maskSize: `${panel.width * k}px auto`,
        WebkitMaskSize: `${panel.width * k}px auto`,
        maskPosition: `${-panel.left * k}px ${-panel.top * k}px`,
        WebkitMaskPosition: `${-panel.left * k}px ${-panel.top * k}px`,
      }}
    >
      <span className="p05-confetti__fall" style={{ backgroundImage: `url("${url}")` }} />
    </span>
  )
}

function Burst({
  job,
  burst,
  panel,
  k,
}: {
  job: JobId
  burst: NonNullable<LayeredScene['burst']>
  panel: ScenePanel
  k: number
}): ReactNode {
  const star = layerUrl(job, 'prop-sparkle')
  const w = burst.w * k
  return (
    <span
      className="p05-burst"
      style={{ left: (burst.cx - panel.left) * k, top: (burst.cy - panel.top) * k, width: w, height: w }}
    >
      {/* 가로 100 · 손끝이 (0, 0) — 선은 손끝 가까이(9)에서 바깥(25)으로 그려지며 뻗는다 */}
      <svg className="p05-burst__rays" viewBox="-50 -100 100 100" aria-hidden="true">
        {BURST_RAYS.map((a, i) => (
          <line
            key={a}
            className="p05-burst__ray"
            x1={0}
            y1={-9}
            x2={0}
            y2={-25}
            pathLength={1}
            transform={`rotate(${a})`}
            style={{ animationDelay: `${0.3 + i * 0.05}s, ${1.1 + i * 0.2}s` }}
          />
        ))}
      </svg>
      {star &&
        BURST_STARS.map((s, i) => {
          const rad = (s.a * Math.PI) / 180
          return (
            <img
              key={i}
              className="p05-burst__star"
              src={star}
              alt=""
              draggable={false}
              style={{
                left: `${50 + 100 * s.r * Math.sin(rad)}%`,
                top: `${100 - 100 * s.r * Math.cos(rad)}%`,
                width: `${100 * s.s}%`,
                animationDelay: `${0.62 + s.delay}s, ${1.3 + s.delay * 2}s`,
              }}
            />
          )
        })}
    </span>
  )
}

/** swap · stay = 창 그림끼리 바뀔 때 — 새 그림은 스르르 겹쳐 나타나고(swap), 앞 그림은 그 밑에 그대로 있다가 빠진다(stay) */
type PropItem = { p: SceneProp; fade?: 'in' | 'out' | 'swap' | 'stay' }

/**
 * 소품(로켓 · 별 · 행성) — 배경 위 · 인물 뒤 (2026-11-26).
 * 같은 배경에서 장면이 바뀌면: 같은 이름은 새 자리 · 크기로 스르르 옮겨 가고, 빠진 것은 사라지고, 새것은 나타난다.
 */
function Props({
  job,
  props,
  panel,
  k,
}: {
  job: JobId
  props: readonly SceneProp[]
  panel: ScenePanel
  k: number
}): ReactNode {
  const [items, setItems] = useState<PropItem[]>(() => props.map((p) => ({ p })))

  // 그리기 전에 바꾼다 — 한 프레임이라도 앞 장면의 인물 · 소품이 새 자막과 같이 보이지 않게 (2026-11-27)
  useLayoutEffect(() => {
    setItems((prev) => {
      const now = new Set(props.map((p) => p.name))
      const gone = (it: PropItem) => it.fade === 'out' || it.fade === 'stay'
      const shown = new Set(prev.filter((it) => !gone(it)).map((it) => it.p.name))
      const leavingRaw = prev.filter((it) => !gone(it) && !now.has(it.p.name))
      // 창 그림이 창 그림으로 바뀐다 (A-10 → A-11)
      const windowSwap =
        leavingRaw.some((it) => it.p.fx === 'window') &&
        props.some((p) => p.fx === 'window' && !shown.has(p.name))
      const leaving = leavingRaw.map(
        (it): PropItem => ({ ...it, fade: windowSwap && it.p.fx === 'window' ? 'stay' : 'out' }),
      )
      return [
        ...leaving,
        ...props.map((p): PropItem =>
          shown.has(p.name) ? { p } : { p, fade: windowSwap && p.fx === 'window' ? 'swap' : 'in' },
        ),
      ]
    })
  }, [props])

  // 움직임이 끝나면 정리한다 — 사라진 것은 빼고, 다 나타난 것은 "나타나는 중" 표시(is-in · is-swap)를 뗀다.
  // 2026-11-29: 표시가 남아 있으면, 마이크 빛이 꺼질 때(두근거림이 끝날 때) 나타나는 움직임이 처음부터 다시 돌아
  // 마이크가 깜빡 사라졌다 나타났다 (경찰관 P-04 — 띵 뒤 "내가 먼저 해 볼게!"로 넘어갈 때). 창 그림은 0.36초 걸려 조금 더 기다린다
  useEffect(() => {
    if (!items.some((it) => it.fade)) return
    const id = window.setTimeout(
      () =>
        setItems((its) =>
          its
            .filter((it) => it.fade !== 'out' && it.fade !== 'stay')
            .map((it): PropItem => (it.fade ? { p: it.p } : it)),
        ),
      POSE_FADE_MS + 80,
    )
    return () => window.clearTimeout(id)
  }, [items])

  return (
    <>
      {items.map(({ p, fade }) => {
        const url = layerUrl(job, p.img ?? p.name)
        if (!url) return null
        return (
          <span
            key={p.name}
            className={`p05-prop${fade ? ` is-${fade}` : ''}`}
            data-prop={p.name}
            data-fx={p.fx}
            data-still={p.still ? 'true' : undefined}
            data-shine={p.shine ? 'true' : undefined}
            data-from={p.from ? 'true' : undefined}
            data-front={p.front ? 'true' : undefined}
            style={
              {
                left: (p.cx - panel.left) * k,
                top: (p.cy - panel.top) * k,
                width: p.w * k,
                // 출발 자리 — 제자리에서 얼마나 떨어져 있고 얼마나 작은지 (움직임은 p05.css p05-prop-from · 2026-11-30 경찰관 P-12)
                ...(p.from && {
                  '--from-x': `${(p.from.cx - p.cx) * k}px`,
                  '--from-y': `${(p.from.cy - p.cy) * k}px`,
                  '--from-s': p.from.w / p.w,
                  '--from-ms': `${p.from.ms}ms`,
                }),
              } as CSSProperties
            }
          >
            <img src={url} alt="" draggable={false} />
            {p.fx === 'mic' && <MicGlow job={job} name={p.img ?? p.name} />}
          </span>
        )
      })}
    </>
  )
}

/**
 * 가운데 마이크의 빛나는 그림 — 보통 마이크와 같은 크기로 위에 겹쳐 두고, 마이크 상태가 demo · live일 때만 보인다
 * ("띵!" 신호 · 녹음 중 · demo로 말하는 대사: "이렇게 되면 말하면 돼!" · 시범의 "준비 완료!" — .p05[data-mic=demo|live] · CSS). 그림이 없으면 CSS 빛만
 */
function MicGlow({ job, name }: { job: JobId; name: string }): ReactNode {
  const url = layerUrl(job, `${name}-glow`)
  if (!url) return null
  return <img className="p05-prop__glow" src={url} alt="" draggable={false} />
}

/**
 * 목소리 게이지 — 그림 위 오른쪽에 크게 덮어 그리는 세로 캡슐 (2026-11-26 — 로켓과 따로, 눈에 띄게 · 꼭대기 작은 로켓은 같은 날 뺌).
 * 아래에서부터 차오른다 (0 ~ 1). 모양은 별빛 유리관 + 오른쪽 눈금 5단계 (2026-11-26 사용자가 시안 중 고름 — p05.css).
 * 아이 차례에는 마이크 소리를 따라 차오르고(paintGauge), 시범의 "준비 완료!"에는 저절로 차오른다(fillGauge — 2026-11-28).
 * 작게 · 무음 반응 끝의 다시 보여 주기 "준비 완료!"에서도 아이가 채운 데서 꽉 차오른다 (redo — 2026-11-28)
 */
function VoiceGauge({
  level,
  shine,
  style,
}: {
  level: number
  shine?: boolean
  /** 자리 (장면의 gaugeBox — 없으면 CSS 기본: 그림 오른쪽 끝) */
  style?: CSSProperties | undefined
}): ReactNode {
  const pct = Math.round(Math.min(1, Math.max(0, level)) * 100)
  return (
    <span className="p05-vgauge" data-shine={shine ? 'true' : undefined} style={style} aria-hidden="true">
      <span className="p05-vgauge__tube">
        <span className="p05-vgauge__track">
          <span className="p05-vgauge__fill" style={{ height: `${pct}%` }} />
        </span>
      </span>
    </span>
  )
}

/** 인물 한 명 — 포즈 그림이 바뀌면 새 포즈가 스르르 나타나고 앞 포즈는 사라진다 (아웃싸운드 탈출기의 포즈 전환처럼) */
function Sprite({
  url,
  cx,
  scale,
  feet,
  panelH,
  who,
  soft = false,
}: {
  url: string | undefined
  cx: number
  /** 이 장면에서의 키 배율 (LayeredScene.scale — 기본 1) */
  scale: number
  /** 이 장면에서의 발끝 세로 자리 (LayeredScene.feet — 기본 FEET) */
  feet: number
  panelH: number
  who: 'girl' | 'boy' | 'pair'
  /**
   * 이 아이가 빠지는 장면으로 갈 때도 스르르 사라진다 (기본은 바로 사라짐 — 창 그림 장면용).
   * 두 아이가 한 그림(pair)으로 바뀌는 장면에서 쓴다 — 따로 선 두 아이와 같이 있는 그림이 겹쳐 바뀌게 (2026-11-29)
   */
  soft?: boolean
}): ReactNode {
  // 포즈마다 자기 자리(cx · 발끝 feet) · 키(scale)를 들고 있다 — 사라지는 앞 포즈는 서 있던 그 자리에서 사라진다
  // (2026-11-29 — 자리가 바뀌는 장면으로 넘어갈 때 앞 포즈가 새 자리로 툭 옮겨 간 뒤 사라지던 것을 고침 · 경찰관 P-02 → P-03)
  const [poses, setPoses] = useState(() => (url ? [{ url, scale, cx, feet, n: 0 }] : []))

  // 그리기 전에 바꾼다 — 한 프레임이라도 앞 장면의 인물 · 소품이 새 자막과 같이 보이지 않게 (2026-11-27)
  useLayoutEffect(() => {
    if (!url) {
      // 이 장면에는 이 아이가 없다 — 보이던 포즈가 스르르 사라진다 (빈 포즈로 바꾼다 · 2026-11-27 A-10)
      setPoses((ps) => {
        const last = ps[ps.length - 1]
        return !last || !last.url ? ps : [last, { url: '', scale, cx, feet, n: last.n + 1 }]
      })
      return
    }
    setPoses((ps) => {
      const last = ps[ps.length - 1]
      // 같은 그림이면 자리 · 키만 그 자리에서 바꾼다
      if (last?.url === url)
        return last.scale === scale && last.cx === cx && last.feet === feet
          ? ps
          : [...ps.slice(0, -1), { ...last, scale, cx, feet }]
      if (last) return [last, { url, scale, cx, feet, n: last.n + 1 }]
      // 여태 없던 그림이 같은 배경에서 새로 나타난다 (pair) — 빈 포즈를 앞에 두어 스르르 나타나게 (그냥 두면 툭 나타난다)
      return soft
        ? [
            { url: '', scale, cx, feet, n: 0 },
            { url, scale, cx, feet, n: 1 },
          ]
        : [{ url, scale, cx, feet, n: 0 }]
    })
  }, [url, scale, cx, feet, soft])

  useEffect(() => {
    if (poses.length < 2) return
    const id = window.setTimeout(() => setPoses((ps) => ps.slice(-1)), POSE_FADE_MS + 40)
    return () => window.clearTimeout(id)
  }, [poses])

  return (
    <>
      {poses.map((pose, i) =>
        !pose.url ? null : (
          <SpritePose
            key={pose.n}
            url={pose.url}
            cx={pose.cx}
            scale={pose.scale}
            feet={pose.feet}
            panelH={panelH}
            who={who}
            fade={
              poses.length < 2
                ? undefined
                : i === 0
                  ? // 다음 장면에 이 아이가 없다(창 그림 장면) — 창이 나오기 전에 빨리 사라진다 (soft면 스르르)
                    poses[1]!.url || soft
                    ? 'out'
                    : 'gone'
                  : // 창 그림 장면에서 돌아온다 — 창이 빠진 뒤에 나타난다
                    poses[0]!.url || soft
                    ? 'in'
                    : 'back'
            }
          />
        ),
      )}
    </>
  )
}

function SpritePose({
  url,
  cx,
  scale,
  feet,
  panelH,
  who,
  fade,
}: {
  url: string
  cx: number
  scale: number
  feet: number
  panelH: number
  who: 'girl' | 'boy' | 'pair'
  fade?: 'in' | 'out' | 'gone' | 'back'
}): ReactNode {
  const [box, setBox] = useState<SpriteBox | undefined>(() => spriteOf(url))

  useEffect(() => {
    if (box) return
    let alive = true
    measureSprite(url)
      .then((b) => {
        if (alive) setBox(b)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [url, box])

  if (!box) return null
  // 키를 판 높이에 맞추고, 헬멧 가운데 · 발끝을 정한 자리에 놓는다
  const s = (BODY_H * scale * panelH) / (box.bottom - box.top)
  return (
    <img
      className={`p05-sprite${fade ? ` is-${fade}` : ''}`}
      data-who={who}
      src={url}
      alt=""
      draggable={false}
      style={{
        left: cx * FRAME_W - box.headCx * s,
        top: feet * panelH - box.bottom * s,
        width: box.width * s,
      }}
    />
  )
}

/**
 * 그림 안 자막 = 말풍선 — 꼬리가 말하는 아이를 가리키고 테두리 색으로 한 번 더 구분한다 (2026-11-24).
 *   여자아이 분홍 · 남자아이 파랑 · 둘이 같이 보라(꼬리 두 개). 말풍선은 가운데 그대로 — 꼬리만 그 아이 쪽으로.
 * 꼬리 자리는 인물이 서는 자리(CAST_CX)에서 계산한다 — 말풍선의 실제 폭을 재서 그 안에서의 자리로 바꾼다.
 * 2026-12-07 "풍선 위에 꽁지 안 맞는 거 좀 맞춰"(사용자 지정):
 *   - 짧은 말풍선("좋아!" 같은)은 가운데에 두면 꼬리가 말풍선 끝에 걸려 말하는 아이까지 못 갔다 — 그럴 때만 말풍선을 그 아이 쪽으로
 *     옮겨 꼬리가 아이 바로 아래에 오게 한다 (그림 칸 밖으로는 안 나간다). 꼬리가 들어가는 말풍선은 예전처럼 가운데 그대로.
 *   - 둘이 같이 말하는데 두 아이가 말풍선보다 멀리 떨어져 있으면 말풍선을 두 아이 사이만큼 넓힌다.
 *   - 꼬리 자리는 장면의 talk(얼굴 자리)가 있으면 그것을, 없으면 인물이 서는 자리(cast)를 쓴다 — 몸을 기울인 그림 · 아이가 배경 그림 안에 있는 장면.
 *   - 아이들이 탄 것이 다가오는 장면(경찰관 P-12 순찰차)은 talkFrom에서 출발해 그것과 같은 움직임으로 꼬리 · 말풍선이 따라간다.
 */
/** 말풍선 꼬리가 둥근 모서리에 걸리지 않게 말풍선 양 끝에서 띄우는 거리 */
const TAIL_MARGIN = 46
/** 말풍선을 옮길 때 그림 칸 양 끝에서 띄우는 거리 */
const BUBBLE_EDGE = 24

interface BubblePlace {
  /** 가운데에서 옮긴 거리 */
  shift: number
  /** 넓힌 폭 (넓히지 않으면 없음) */
  width?: number
  /** 꼬리 자리 — 말풍선 왼쪽 끝에서 */
  tails: number[]
}

/**
 * 말풍선을 얼마나 옮기고 꼬리를 어디에 둘지 (그림 칸 기준 px).
 *   center: 옮기지 않았을 때 말풍선 가운데 · w: 말풍선 폭 · lo / hi: 말풍선이 놓일 수 있는 왼쪽 · 오른쪽 끝 · targets: 말하는 아이 자리
 */
function placeBubble(center: number, w0: number, lo: number, hi: number, targets: readonly number[]): BubblePlace {
  if (targets.length === 0) return { shift: 0, tails: [] }
  const span = Math.max(...targets) - Math.min(...targets)
  // 꼬리가 모두 들어가는 폭 — 놓일 수 있는 폭보다 넓게는 안 한다
  const w = Math.min(Math.max(w0, span + 2 * TAIL_MARGIN), hi - lo)
  const base = center - w / 2
  // 꼬리가 모두 들어가는 말풍선 왼쪽 끝의 범위 — 그 안에서 가운데(base)에 가장 가까운 자리
  const need = Math.max(...targets) - (w - TAIL_MARGIN)
  const allow = Math.min(...targets) - TAIL_MARGIN
  let left = need <= allow ? Math.min(allow, Math.max(need, base)) : (need + allow) / 2
  left = Math.min(hi - w, Math.max(lo, left))
  return {
    shift: left - base,
    width: w > w0 ? w : undefined,
    tails: targets.map((t) => Math.min(w - TAIL_MARGIN, Math.max(TAIL_MARGIN, t - left))),
  }
}

/** 말풍선이 따라가는 움직임 — 아이들이 탄 소품의 움직임(p05.css p05-prop-from)과 같게 */
const BUBBLE_FOLLOW_EASE = 'cubic-bezier(0.45, 0, 0.25, 1)'
const BUBBLE_FOLLOW_DELAY_MS = 350

function SpeechBubble({
  text,
  who,
  cast,
  talk,
  from,
}: {
  text: string
  who: Who | null
  /** 장면마다 바뀐 인물 자리 (LayeredScene.cast · 판 폭 대비) */
  cast?: { girl?: number; boy?: number }
  /** 꼬리가 가리킬 얼굴 자리 — 있으면 cast보다 먼저 (LayeredScene.talk) */
  talk?: { girl?: number; boy?: number }
  /** 이 자리에서 출발해 talk · cast로 따라간다 (LayeredScene.talkFrom) */
  from?: { girl?: number; boy?: number; ms: number }
}): ReactNode {
  const ref = useRef<HTMLParagraphElement>(null)
  const [place, setPlace] = useState<BubblePlace & { follow?: number }>({ shift: 0, tails: [] })
  const shiftRef = useRef(0)
  const long = text.replace(/\s/g, '').length > SUBTITLE_LONG_CHARS

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !who) {
      shiftRef.current = 0
      setPlace({ shift: 0, tails: [] })
      return
    }
    // 말풍선은 left 50%(목소리 게이지가 있으면 50% − 60px) + translate −50% — offsetLeft는 옮기기 전 가운데 자리
    // (지금 옮겨 둔 만큼 margin-left를 빼서 잰다). 놓일 수 있는 곳은 그 가운데를 중심으로 그림 칸 양 끝까지 (게이지 자리는 비운다)
    const w = el.offsetWidth
    const center = el.offsetLeft - shiftRef.current
    const kids: Kid[] = who === 'both' ? ['girl', 'boy'] : [who]
    const at = (src: { girl?: number; boy?: number } | undefined): number[] =>
      kids.map((k) => (src?.[k] ?? talk?.[k] ?? cast?.[k] ?? CAST_CX[k]) * FRAME_W)
    const placeFor = (src: { girl?: number; boy?: number } | undefined): BubblePlace =>
      placeBubble(center, w, BUBBLE_EDGE, 2 * center - BUBBLE_EDGE, at(src))
    const end = placeFor(undefined)
    if (!from) {
      shiftRef.current = end.shift
      setPlace(end)
      return
    }
    // 출발 자리에 먼저 그리고, 다음 프레임에 끝 자리로 — CSS transition이 소품과 같은 움직임으로 옮긴다
    const start = placeFor(from)
    shiftRef.current = start.shift
    setPlace(start)
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => {
        shiftRef.current = end.shift
        setPlace({ ...end, width: Math.max(end.width ?? 0, start.width ?? 0) || undefined, follow: from.ms })
      })
    })
    return () => cancelAnimationFrame(id)
  }, [text, who, cast, talk, from])

  const follow = place.follow ? `${place.follow}ms ${BUBBLE_FOLLOW_EASE} ${BUBBLE_FOLLOW_DELAY_MS}ms` : undefined
  return (
    <p
      ref={ref}
      className="p05-subtitle"
      data-long={long}
      data-who={who ?? undefined}
      style={{
        marginLeft: place.shift || undefined,
        minWidth: place.width,
        transition: follow && `margin-left ${follow}`,
      }}
    >
      {place.tails.map((x, i) => (
        <svg
          key={i}
          className="p05-subtitle__tail"
          style={{ left: x, transition: follow && `left ${follow}` }}
          viewBox="0 0 70 50"
          aria-hidden="true"
          focusable="false"
        >
          {/* 픽셀 그대로(70×50) — y 42~46이 말풍선 테두리(4px) 자리.
              ① 흰 면이 꼬리 안쪽과 그 아래 테두리를 지워 말풍선 안과 하나로 잇고
              ② 선은 테두리 한가운데(y 44)에서 둥글게 끝나 테두리 선에 그대로 녹아든다 */}
          <path className="p05-subtitle__tail-fill" d="M4 44 L35 4 L66 44 L66 47 L4 47 Z" />
          <path className="p05-subtitle__tail-line" d="M4 44 L35 4 L66 44" />
        </svg>
      ))}
      {text}
    </p>
  )
}

/** 그림 아래 큰 글씨 — 따옴표 안에 따라 말할 말. 만 4세는 지금 어절을 진하게 */
function BigLine({ big }: { big: Big }): ReactNode {
  // 한 덩어리로 감싼다 — 줄(p)이 flex라, 낱말마다 따로 놓이면 낱말 사이 띄어쓰기가 사라진다
  return (
    <span className="p05-line__text">
      “
      {big.words.map((word, i) => (
        <span key={`${i}-${word}`}>
          {i > 0 && ' '}
          <span
            className={
              big.current === null
                ? 'p05-word'
                : i === big.current
                  ? 'p05-word is-now'
                  : i < big.current
                    ? 'p05-word is-done'
                    : 'p05-word is-later'
            }
          >
            {word}
          </span>
        </span>
      ))}
      ”
    </span>
  )
}

const MIC_LABEL: Record<Exclude<MicState, 'error'>, string> = {
  wait: '먼저 들어 봐요',
  demo: '띵! 하면 말해요',
  live: '지금 말해요!',
  listening: '잘 듣고 있어요',
}

/**
 * 아래 마이크 알약 — 시안의 [말하기 시작] 자리. 누르는 버튼이 아니다 (버튼 없음 — 2026-11-23).
 * 마이크를 못 켰을 때만 [다시 시도] 버튼이 된다.
 */
function MicPill({
  state,
  micRef,
  onRetry,
}: {
  state: MicState
  micRef: RefObject<HTMLDivElement>
  onRetry: () => void
}): ReactNode {
  if (state === 'error') {
    return (
      <button type="button" className="p05-mic p05-mic--retry" onClick={onRetry}>
        <span className="p05-mic__label">다시 시도</span>
        <span className="p05-mic__icon" aria-hidden="true">
          <MicIcon />
        </span>
      </button>
    )
  }
  return (
    <div className="p05-mic" data-state={state} ref={micRef} role="status" aria-label={MIC_LABEL[state]}>
      {/* 녹음 중에는 글자 대신 실제 목소리 파형 — 소리가 들어가고 있는지 눈으로 본다 */}
      <span className="p05-wave" aria-hidden="true">
        {Array.from({ length: WAVE_BARS }, (_, i) => (
          <i key={i} />
        ))}
      </span>
      <span className="p05-mic__label">
        {MIC_LABEL[state]}
        {state === 'listening' && (
          <span className="p05-mic__dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        )}
      </span>
      <span className="p05-mic__icon" aria-hidden="true">
        <MicIcon />
      </span>
    </div>
  )
}

function MicIcon(): ReactNode {
  return (
    <svg viewBox="0 0 48 48" focusable="false">
      <rect x="17" y="6" width="14" height="24" rx="7" fill="currentColor" />
      <path
        d="M11 23a13 13 0 0 0 26 0M24 36v6"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  )
}
