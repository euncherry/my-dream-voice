/**
 * shared/report.ts — 보호자 리포트의 내용 (문구의 원본은 여기 한 곳이다)
 *
 * 근거: 기획 리포트 명세(2026-12-04에 받은 것) · SPEC §4-2 · docs/REPORT_TEMPLATE.md 맨 위
 *
 * 쓰는 곳: 리포트 PDF(renderer/report/ReportPage.tsx — main/reportPdf.ts가 PDF로 만든다) · P-07 미리보기(앞부분만) · 다시 보내기.
 * 내용을 바꾸는 값은 **나이 · 직업 · 소리 결과 · 체험한 날**뿐이다 (40가지). 이름 · 이메일 · 받아쓴 글자는 받지 않는다.
 *
 * ⚠️ 작성 원칙 (CLAUDE.md 금지사항 7~10)
 *   - 점수 · 별점 · 백분율 · 또래 비교 · 자모 개수 · 실제 인식된 글자를 넣지 않는다. 다르게 인식된 낱말이 무엇인지도 적지 않는다
 *   - 결과 표현은 "잘 인식되었어요 / 잘 인식되지 않았어요" 두 가지뿐이고, 주어는 아이가 아니라 AI의 인식이다
 *   - 면책 문구(disclaimer)는 늘 넣는다
 * 기획 명세와 다른 곳: 관찰 결과의 "또렷하게"를 뺐다 — 절반만 맞아도 "잘 인식됨"이라 (2026-12-04 사용자).
 * 이 파일은 Electron · 화면을 쓰지 않는다 (순수 계산).
 */

import { PLACE } from './constants'
import { ageGroupLabel, markedText, scenarioFor, targetSoundsFor } from './jobs'
import type { AgeGroup, JobId, MarkedPart, ReportInput, TargetSound } from './types'

/** 리포트에 적는 직업 이름 — 키오스크 카드(jobs.ts label)와 다를 수 있다: "크리에이터" ↔ "콘텐츠크리에이터" (2026-12-10 경찰관 · 우주비행사는 카드와 같게 통일) */
const JOB_COPY: Record<JobId, { name: string; scene: string; closing: string }> = {
  police: {
    name: '경찰관',
    scene: '공원에 나타난 수상한 사람 잡기',
    closing: '오늘 든든한 경찰관이 되어 모두의 안전을 지켰어요!',
  },
  singer: {
    name: '아이돌',
    scene: '콘서트 무대에서 팬들에게 첫인사하기',
    closing: '오늘 반짝반짝 아이돌이 되어 무대에서 팬들을 만났어요!',
  },
  astronaut: {
    name: '우주비행사',
    scene: '우주선을 타고 새로운 별로 여행 떠나기',
    closing: '오늘 용감한 우주비행사가 되어 새로운 별을 찾아 여행을 떠났어요!',
  },
  creator: {
    name: '콘텐츠크리에이터',
    scene: '구독자에게 새 영상 소개하기',
    closing: '오늘 멋진 크리에이터가 되어 구독자에게 새 영상을 소개했어요!',
  },
}

const SOUND_COPY: Record<TargetSound, { name: string; desc: string }> = {
  ㄹ: { name: '모음 사이 ㄹ', desc: '앞뒤에 모음이 있는 ㄹ이에요' },
  'ㅅ·ㅆ': { name: '모음 앞 ㅅ·ㅆ', desc: '바로 뒤에 모음이 오는 ㅅ·ㅆ이에요' },
}

const WHY: Record<AgeGroup, string> = {
  '4':
    "ㄹ은 소리 내는 방법이 까다로워 우리말 자음 가운데 비교적 늦게 익히는 소리예요. 같은 ㄹ이라도 놓이는 위치에 따라 익히는 시기가 달라요. '별'처럼 받침에 오는 ㄹ은 일찍 익히지만, '노래'처럼 모음 사이에 오는 ㄹ은 만 4세 무렵 한창 익혀 가는 소리예요. 그래서 오늘은 모음 사이 ㄹ이 들어 있는 직업 문장을 말해 보고, AI가 아이의 말을 어떻게 알아듣는지 살펴봤어요.",
  '5':
    "ㄹ, ㅅ·ㅆ은 소리 내는 방법이 까다로워 우리말 자음 가운데 비교적 늦게 익히는 소리예요. '노래'처럼 모음 사이에 오는 ㄹ은 혀끝을 윗잇몸에 가볍게 한 번 튕겨서 내고, '사과'처럼 모음 앞에 오는 ㅅ·ㅆ은 혀끝과 윗잇몸 사이의 좁은 틈으로 바람을 내보내야 해요. 특히 모음 앞 ㅅ·ㅆ은 만 5세 무렵 한창 익혀 가는 소리예요. 그래서 오늘은 모음 사이 ㄹ과 모음 앞 ㅅ·ㅆ이 들어 있는 직업 문장을 말해 보고, AI가 아이의 말을 어떻게 알아듣는지 살펴봤어요.",
  '6+':
    "ㄹ, ㅅ·ㅆ은 소리 내는 방법이 까다로워 우리말 자음 가운데 비교적 늦게 익히는 소리로 알려져 있어요. '노래'처럼 모음 사이에 오는 ㄹ은 혀끝을 윗잇몸에 가볍게 한 번 튕겨서 내고, '사과'처럼 모음 앞에 오는 ㅅ·ㅆ은 혀끝과 윗잇몸 사이의 좁은 틈으로 바람을 내보내야 해요. 그래서 오늘은 모음 사이 ㄹ과 모음 앞 ㅅ·ㅆ이 들어 있는 직업 문장을 말해 보고, AI가 아이의 말을 어떻게 알아듣는지 살펴봤어요.",
}

/** 지금은 글자 전체를 칠한다 — 자음만 칠하기로 하면 기획 문구 "색칠된 자음이 살펴본 소리예요"로 되돌린다 (디자인이 정한다) */
const LEGEND_NOTE = '색칠된 글자가 살펴본 소리예요'

const PRACTICE = {
  ㄹ: ['같이 노[래] 부[르]자', '귀여운 노[란] 오[리]'],
  'ㅅ·ㅆ': ['[사]과 [세] 개 주[세]요', '모자 [쓰]고 [소]풍 가요'],
  both: ['같이 노[래] 부[르]자', '모자 [쓰]고 [소]풍 가요'],
} as const

/** 낱자 하나 — 살펴본 소리를 자음 · 모음으로 풀어 보여 줄 때 (2026-12-04 사용자: "해당하는 [자음, 모음]을 한 번 더 표시") */
export interface Jamo {
  text: string
  role: 'consonant' | 'vowel'
}

export interface ReportSoundItem {
  sound: TargetSound
  name: string
  desc: string
  /** 그 소리의 모양 — 모음 사이 ㄹ = [모음, ㄹ, 모음] · 모음 앞 ㅅ·ㅆ = [ㅅ·ㅆ, 모음] (낱말 아래 낱자 풀이를 읽는 열쇠) */
  pattern: Jamo[]
  /** 그 소리가 든 낱말 — 그 소리의 글자만 표시 */
  words: MarkedPart[][]
  /** words와 같은 순서 — 낱말마다 표시한 글자를 낱자로 푼 것 (표시한 글자가 둘이면 묶음도 둘) */
  jamo: Jamo[][][]
}

/** 앞부분 — P-07 미리보기에는 이것만 나온다 (결과를 모르고도 만들 수 있다) */
/** 1쪽 머리 맨 위 작은 글자 — PDF와 P-07 미리보기가 같이 쓴다 */
export const REPORT_BRAND = 'MY DREAM VOICE'

export interface ReportFront {
  job: JobId
  title: string
  subtitle: string
  record: {
    jobTitle: string
    jobLine: string
    spokenTitle: string
    lines: MarkedPart[][]
    legend: { sound: TargetSound; name: string }[]
    legendNote: string
  }
  sounds: { title: string; items: ReportSoundItem[]; whyTitle: string; why: string }
}

export interface ReportContent extends ReportFront {
  /** 1쪽 머리 맨 위 작은 글자 (2026-12-08 디자인 — 예전: 로고 그림) */
  brand: string
  /** 2쪽 머리 제목 (2026-12-08 디자인) */
  guardianTitle: string
  observation: {
    title: string
    items: { sound: TargetSound; caption: string; well: boolean; text: string }[]
    scope: string
  }
  /** 인식 안 된 소리가 있을 때만 */
  reason?: { title: string; items: { label: string; text: string }[]; note: string }
  practice?: { title: string; body: string; readAloud: string; sentences: MarkedPart[][]; tipTitle: string; tip: string }
  hearing: {
    title: string
    body: string
    filesLabel: string
    files: string[]
    ifTitle: string
    steps: string[]
    caution: string
  }
  closing: string
  disclaimer: string
}

/** 낱말이 그 문장의 어디인지 찾아, 그 소리의 글자만 표시해 잘라 낸다 */
function wordParts(line: MarkedPart[], word: string, sound: TargetSound): MarkedPart[] {
  const text = line.map((p) => p.text).join('')
  const start = text.indexOf(word)
  if (start < 0) throw new Error(`report.ts: "${text}"에 "${word}"가 없다`)
  const out: MarkedPart[] = []
  let at = 0
  for (const part of line) {
    const from = Math.max(start, at)
    const to = Math.min(start + word.length, at + part.text.length)
    if (from < to) {
      const piece = part.text.slice(from - at, to - at)
      const last = out[out.length - 1]
      if (part.sound === sound) out.push({ text: piece, sound })
      else if (last && !last.sound) last.text += piece
      else out.push({ text: piece })
    }
    at += part.text.length
  }
  return out
}

// ── 낱자 풀이 ──
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
const PATTERN: Record<TargetSound, Jamo[]> = {
  ㄹ: [
    { text: '모음', role: 'vowel' },
    { text: 'ㄹ', role: 'consonant' },
    { text: '모음', role: 'vowel' },
  ],
  'ㅅ·ㅆ': [
    { text: 'ㅅ·ㅆ', role: 'consonant' },
    { text: '모음', role: 'vowel' },
  ],
}

/** 한글 한 글자 → 첫소리 · 가운뎃소리 (받침은 쓰지 않는다) */
function split(ch: string): { cho: string; jung: string; jong: boolean } {
  const code = ch.charCodeAt(0) - 0xac00
  if (ch.length !== 1 || code < 0 || code > 11171) throw new Error(`report.ts: "${ch}"는 한글 한 글자가 아니다`)
  return { cho: CHO[Math.floor(code / 588)], jung: JUNG[Math.floor((code % 588) / 28)], jong: code % 28 !== 0 }
}

/**
 * 낱말에서 표시한 글자마다 그 소리를 낱자로 푼다.
 * 모음 사이 ㄹ → [앞 글자의 모음, ㄹ, 그 글자의 모음] · 모음 앞 ㅅ·ㅆ → [ㅅ 또는 ㅆ, 그 글자의 모음].
 * 문장 표시(jobs.ts)가 이 모양과 어긋나면 던진다 — 40가지를 다 만들어 보는 점검(MDV_REPORT_SAMPLES)에서 걸린다.
 */
function jamoOf(word: MarkedPart[], sound: TargetSound): Jamo[][] {
  const chars = word.flatMap((p) => [...p.text].map((ch) => ({ ch, marked: p.sound === sound })))
  return chars.flatMap(({ ch, marked }, i) => {
    if (!marked) return []
    const { cho, jung } = split(ch)
    if (sound === 'ㄹ') {
      const before = chars[i - 1] && split(chars[i - 1].ch)
      if (cho !== 'ㄹ' || !before || before.jong) throw new Error(`report.ts: "${ch}"는 모음 사이 ㄹ이 아니다`)
      return [[{ text: before.jung, role: 'vowel' as const }, { text: cho, role: 'consonant' as const }, { text: jung, role: 'vowel' as const }]]
    }
    if (cho !== 'ㅅ' && cho !== 'ㅆ') throw new Error(`report.ts: "${ch}"는 ㅅ·ㅆ으로 시작하지 않는다`)
    return [[{ text: cho, role: 'consonant' as const }, { text: jung, role: 'vowel' as const }]]
  })
}

/** "2026.12.04" — 체험한 날 (기기 현지 날짜 · 다시 보낸 날이 아니다) */
function dateLabel(createdAt: string): string {
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) throw new Error('report.ts: 체험한 날을 읽을 수 없다')
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}.${p(date.getMonth() + 1)}.${p(date.getDate())}`
}

/** 마무리 장면 문장 (리포트 2쪽 끝) — 직업만으로 정해진다. P-07 A모드 화면에도 쓴다 (2026-12-09 — 직업 칭찬 · 목소리 이야기 없음) */
export function reportClosing(job: JobId): string {
  return JOB_COPY[job].closing
}

export function buildReportFront(input: Omit<ReportInput, 'sounds'>): ReportFront {
  const { ageGroup, job } = input
  const copy = JOB_COPY[job]
  const turns = scenarioFor(job, ageGroup).turns
  const sounds = targetSoundsFor(ageGroup)

  const items: ReportSoundItem[] = sounds.map((sound) => {
    const seen = new Set<string>()
    const words = turns.flatMap(({ line }) =>
      line.targets
        .filter((t) => t.sound === sound && !seen.has(t.word) && Boolean(seen.add(t.word)))
        .map((t) => wordParts(line.marked, t.word, sound)),
    )
    return { sound, ...SOUND_COPY[sound], pattern: PATTERN[sound], words, jamo: words.map((w) => jamoOf(w, sound)) }
  })

  return {
    job,
    title: '오늘의 목소리 리포트',
    subtitle: `어린이 (${ageGroupLabel(ageGroup)}) · ${dateLabel(input.createdAt)} · ${PLACE}`,
    record: {
      jobTitle: '오늘 참여한 직업',
      jobLine: `${copy.name} — ${copy.scene}`,
      spokenTitle: '오늘 말한 문장',
      lines: turns.map((t) => t.line.marked),
      legend: sounds.map((sound) => ({ sound, name: SOUND_COPY[sound].name })),
      legendNote: LEGEND_NOTE,
    },
    sounds: {
      title: '오늘 살펴본 소리',
      items,
      whyTitle: sounds.length > 1 ? '왜 이 소리들을 살펴봤나요?' : '왜 이 소리를 살펴봤나요?',
      why: WHY[ageGroup],
    },
  }
}

export function buildReport(input: ReportInput): ReportContent {
  const { ageGroup, job, sounds: results } = input
  const sounds = targetSoundsFor(ageGroup)

  const observed = sounds.map((sound) => {
    const result = results.find((r) => r.sound === sound)?.result
    // 빠진 소리를 "잘 인식됨"이나 "인식 안 됨"으로 지어내지 않는다 — PDF를 만들지 않고 실패로 남긴다
    if (!result) throw new Error(`report.ts: ${sound}의 결과가 없다`)
    const well = result === 'well'
    return {
      sound,
      well,
      caption: `${SOUND_COPY[sound].name} 소리가 들어 있는 단어`,
      text: well ? '잘 인식되었어요' : '잘 인식되지 않았어요',
    }
  })
  const missed = observed.filter((o) => !o.well).map((o) => o.sound)
  const these = missed.length > 1 ? '이 소리들을' : '이 소리를'

  const content: ReportContent = {
    ...buildReportFront(input),
    brand: REPORT_BRAND,
    guardianTitle: '보호자님께',
    observation: {
      title: '오늘의 관찰 결과',
      items: observed,
      scope: `이 결과는 아이가 말한 문장 전체가 아니라, ${sounds.map((s) => SOUND_COPY[s].name).join(', ')} 소리만 골라서 살펴본 거예요. 그래서 문장 속 다른 단어나 다른 소리를 빼먹거나 바꿔 말했더라도 결과에는 들어가지 않아요.`,
    },
    hearing: {
      title: '[참고용] 소리 잘 듣는지 확인해 보기',
      body: '말소리를 익히려면 소리를 잘 듣는 것도 중요해요. 양쪽 귀가 각각 잘 듣는지 알아보려면 한쪽 귀씩 따로 들어 봐야 해요. 조용한 곳에서 오른쪽 이어폰만 아이의 오른쪽 귀에 끼우고, 메일에 함께 보낸 소리 파일 3개를 차례로 들려주세요. 그다음 오른쪽 이어폰을 빼고 왼쪽 이어폰을 왼쪽 귀에 끼워 똑같이 들려주세요. 소리가 들릴 때마다 손을 들어 보게 해 주세요.',
      filesLabel: '메일에 첨부한 소리 파일',
      files: ['1,000Hz', '2,000Hz', '4,000Hz'],
      ifTitle: '잘 들리지 않는 소리가 있다면',
      steps: [
        '이어폰을 바르게 꼈는지, 연결과 소리 크기는 괜찮은지, 그날 아이의 컨디션은 어떤지 먼저 확인해 주세요.',
        '다른 날 조용한 곳에서 한 번 더 들려주세요.',
        '다시 들려줘도 같은 쪽에서 같은 소리가 잘 들리지 않는다면, 아이를 꾸준히 살펴보면서 전문가와 상담해 보는 방법도 있어요.',
      ],
      caution: '처음에는 작은 소리로 시작해 편안한 크기로만 들려주세요. 이 확인은 의학적인 청력 검사가 아니에요.',
    },
    closing: JOB_COPY[job].closing,
    disclaimer:
      '이 결과는 오늘 말한 두 문장을 AI가 어떻게 알아들었는지 알려 드리는 참고용 안내예요. 발달을 평가하거나 의료적으로 진단하는 결과가 아니에요.',
  }

  const firstMissed = missed[0]
  if (firstMissed) {
    content.reason = {
      title: '잘 인식되지 않은 데에는 여러 이유가 있을 수 있어요',
      items: [
        {
          label: 'AI와 환경',
          text: 'AI는 아직 아이 목소리를 어른 목소리만큼 잘 알아듣지 못할 때가 있고, 주변 소리나 기기 상태에 따라 목소리가 충분히 담기지 않기도 해요.',
        },
        {
          label: '아이와 상황',
          text:
            ageGroup === '6+'
              ? '처음 해 보는 체험이라 긴장했거나, 역할에 신이 나서 평소와 다르게 말했을 수도 있어요.'
              : '처음 해 보는 체험이라 긴장했거나, 역할에 신이 나서 평소와 다르게 말했거나, 아직 익혀 가는 소리라 조금 다르게 들렸을 수도 있어요.',
        },
      ],
      note: `오늘 결과는 짧은 한 번의 관찰이니 참고로만 봐 주시고, 평소 편안할 때 아이가 ${these} 어떻게 내는지 함께 지켜봐 주세요.`,
    }
    content.practice = {
      title: '집에서 가볍게 들어 보세요',
      body: `아래 문장에는 ${missed.join(', ')} 소리가 여러 번 들어 있어요. 보호자가 또박또박 읽어 주고 아이가 따라 말해 보게 하면, 편안한 상태에서 아이가 ${these} 어떻게 내는지 들어 볼 수 있어요. 아이가 따라 하지 않아도 괜찮아요. 다르게 말하더라도 고쳐 주기보다, 바른 소리로 다시 여러 번 들려주세요.`,
      readAloud: '아이에게 읽어 주세요',
      sentences: PRACTICE[missed.length > 1 ? 'both' : firstMissed].map(markedText),
      tipTitle: '동화책 따라 읽기도 좋아요',
      tip: '같은 방법으로 아이가 좋아하는 동화책을 한 문장씩 읽어 주며 바른 소리를 자주 들려주세요. 매일 짧게, 즐겁게 하는 것이 좋아요.',
    }
  }
  return content
}

/** 나올 수 있는 리포트 40가지 — 점검용 */
export function allReportInputs(createdAt: string): ReportInput[] {
  const out: ReportInput[] = []
  for (const job of Object.keys(JOB_COPY) as JobId[]) {
    for (const ageGroup of ['4', '5', '6+'] as AgeGroup[]) {
      const sounds = targetSoundsFor(ageGroup)
      for (let bits = 0; bits < 1 << sounds.length; bits++) {
        out.push({
          ageGroup,
          job,
          createdAt,
          sounds: sounds.map((sound, i) => ({ sound, result: bits & (1 << i) ? 'different' : 'well' })),
        })
      }
    }
  }
  return out
}
