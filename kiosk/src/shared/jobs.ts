/**
 * src/shared/jobs.ts — 직업 4종 · 연령 구간 · 관찰 목표음 · 시나리오 데이터 (v2)
 *
 * SPEC.md §3-2 / §5 · PAGE_SPEC P-05 기준.
 *
 * 따라 말할 문장(직업마다 2개 × 만 4 · 5 · 6세 이상 — 2026-11-24 연령마다 다른 문장, 만 4세도 끊지 않는다):
 *    ✅ 경찰관 · 우주비행사 · 아이돌 · 크리에이터 모두 2026-12-01 **확정 목록 그대로**('confirmed').
 *    (의사 · 로봇개발자는 2026-12-02 직업에서 빠졌다)
 */

import type {
  AgeGroup,
  ContentSource,
  JobDef,
  JobId,
  LinePart,
  MarkedPart,
  Scenario,
  ScenarioTurn,
  TargetLine,
  TargetSound,
} from './types'

// ────────────────────────────────────────────────────────────
// 직업 4종 (SPEC §5 — 2026-11-18 · 2026-12-02 의사 · 로봇개발자 빠짐)
// ────────────────────────────────────────────────────────────

export const JOBS: JobDef[] = [
  { id: 'police', label: '경찰관', category: 'traditional', placeholderColor: '#3f5aa6' },
  { id: 'astronaut', label: '우주비행사', category: 'future', placeholderColor: '#6b5ce8' },
  { id: 'singer', label: '아이돌', category: 'traditional', placeholderColor: '#d05ac2' },
  { id: 'creator', label: '크리에이터', category: 'future', placeholderColor: '#4ac2a0' },
]

export const JOB_BY_ID: Record<JobId, JobDef> = Object.fromEntries(
  JOBS.map((j) => [j.id, j]),
) as Record<JobId, JobDef>

export function jobLabel(id: JobId): string {
  return JOB_BY_ID[id]?.label ?? id
}

// ────────────────────────────────────────────────────────────
// 연령 구간 (SPEC §3-2 — 만 4세 / 만 5세 / 만 6세 이상)
// ────────────────────────────────────────────────────────────

export const AGE_GROUPS: AgeGroup[] = ['4', '5', '6+']

/** 화면 · 리포트 표기용 */
export function ageGroupLabel(ageGroup: AgeGroup): string {
  return ageGroup === '6+' ? '만 6세 이상' : `만 ${ageGroup}세`
}

/**
 * 연령 구간별 관찰 목표음 (SPEC §3-2 — 2026-12-02 확정 문장 표대로)
 *  - 만 4세: 모음 사이 ㄹ만 (만 4세 문장에는 ㅅ·ㅆ 판정 음절이 없다 — '사랑해요'의 사도 판정하지 않음)
 *  - 만 5세 · 만 6세 이상: 모음 사이 ㄹ · 모음 앞 ㅅ·ㅆ
 * 받침 ㄹ · ㅣ 앞 ㅅ 같은 보조 소리는 판정하지 않는다 (docs/P05_SCENARIO.md 문장 표)
 */
export function targetSoundsFor(ageGroup: AgeGroup): TargetSound[] {
  return ageGroup === '4' ? ['ㄹ'] : ['ㄹ', 'ㅅ·ㅆ']
}

// ────────────────────────────────────────────────────────────
// 시나리오 — 직업 × 연령 → 따라 말할 문장 2개 (docs/P05_SCENARIO.md §2)
// ────────────────────────────────────────────────────────────
//
// 장면 · 캐릭터 대사 · 연습("준비 완료!") 같은 대본은 화면 쪽 renderer/p05/script.ts 에 있다.
// 여기는 리포트 · 분석 · 서버도 같이 쓰는 "따라 말할 문장"만 둔다.
//
// ⚠️ 2026-11-24 — 만 4 · 5 · 6세 이상 **모두 다른 문장**이고, 만 4세도 **끊지 않고 한 번에** 말한다.
//    ✅ 2026-12-01 확정('confirmed'): 경찰관 · 우주비행사 · 아이돌 · 크리에이터 — 확정 목록 그대로.
//    targets는 문장 속 살펴볼 소리와 그 소리가 든 낱말만 둔다 (판정 음절 · 보조 소리는 시나리오 문서의 문장 표 — 분석은 사이드카 몫)

/** 문장 데이터의 짧은 소리 표기 → 목표음 ('ㅅ'은 모음 앞 ㅅ·ㅆ 덩어리) */
const SOUND_CODE: Record<string, TargetSound> = { ㄹ: 'ㄹ', ㅅ: 'ㅅ·ㅆ' }

/** "ㅅ 수상한·사람 · ㄹ 사람" → 목표 소리와 그 소리가 든 낱말 */
function targets(spec: string): TargetLine['targets'] {
  return spec.split(' · ').flatMap((group) => {
    const [code, words] = group.split(' ') as [string, string]
    const sound = SOUND_CODE[code]
    if (!sound) throw new Error(`jobs.ts: 모르는 소리 표기 "${code}" (${spec})`)
    return words.split('·').map((word) => ({ sound, word }))
  })
}

/**
 * "우[리]가" → 글자 조각. 소리는 [ ] 안 글자의 첫소리로 안다 (ㄹ → ㄹ · ㅅ · ㅆ → ㅅ·ㅆ).
 * 자동 규칙으로 찾지 않는다 — 표에 없는 글자(만 4세 "사랑해요"의 사 · 문장 첫 글자 "새")까지 칠하게 된다
 */
export function markedText(spec: string): MarkedPart[] {
  return spec
    .split(/(\[.\])/)
    .filter(Boolean)
    .map((part) => {
      if (part.length !== 3 || part[0] !== '[') return { text: part }
      const syllable = part[1]!
      const initial = Math.floor((syllable.charCodeAt(0) - 0xac00) / 588)
      const sound: TargetSound | undefined = initial === 5 ? 'ㄹ' : initial === 9 || initial === 10 ? 'ㅅ·ㅆ' : undefined
      if (!sound) throw new Error(`jobs.ts: 살펴볼 소리가 아닌 글자 "${syllable}" (${spec})`)
      return { text: syllable, sound }
    })
}

interface SentenceDef {
  text: string
  /** 같은 문장에 살펴볼 글자를 [ ]로 표시한 것 — 확정 문장 표의 판정 음절 그대로 (리포트 표시용 · 2026-12-04) */
  marks: string
  targets: string
  source?: ContentSource
}

/** 연령마다 문장 ① ② — 만 4 · 5 · 6+ 모두 다른 문장 (2026-11-24) */
type JobSentences = Record<AgeGroup, [SentenceDef, SentenceDef]>

const SENTENCES: Record<JobId, JobSentences> = {
  // 경찰관 — 2026-12-01 확정 (police_4_1 ~ police_6_2)
  police: {
    '4': [
      { text: '도둑 잡으러, 출동!', marks: '도둑 잡으[러], 출동!', targets: 'ㄹ 잡으러', source: 'confirmed' },
      { text: '우리가 도와줄게요!', marks: '우[리]가 도와줄게요!', targets: 'ㄹ 우리가', source: 'confirmed' },
    ],
    '5': [
      { text: '저기 수상한 사람 발견!', marks: '저기 [수][상]한 [사][람] 발견!', targets: 'ㅅ 수상한·사람 · ㄹ 사람', source: 'confirmed' },
      { text: '꼼짝 마라, 손 들어!', marks: '꼼짝 마[라], [손] 들어!', targets: 'ㄹ 마라 · ㅅ 손', source: 'confirmed' },
    ],
    '6+': [
      { text: '본부! 수상한 사람을 발견했다!', marks: '본부! [수][상]한 [사][람]을 발견했다!', targets: 'ㅅ 수상한·사람을 · ㄹ 사람을', source: 'confirmed' },
      { text: '꼼짝 마라! 두 손 위로 올려!', marks: '꼼짝 마[라]! 두 [손] 위[로] 올려!', targets: 'ㄹ 마라·위로 · ㅅ 손', source: 'confirmed' },
    ],
  },
  // 우주비행사 — 발화 대사 자문 자료 3.5 (2026-11-24 사용자 제공) 그대로 · 2026-12-01 확정 목록과 같다 (space_4_1 ~ space_6_2)
  astronaut: {
    '4': [
      { text: '우주로 날아가자!', marks: '우주[로] 날아가자!', targets: 'ㄹ 우주로', source: 'confirmed' },
      { text: '별나라로 출발!', marks: '별나[라][로] 출발!', targets: 'ㄹ 별나라로', source: 'confirmed' },
    ],
    '5': [
      { text: '우주선 발사 준비 끝!', marks: '우주[선] 발[사] 준비 끝!', targets: 'ㅅ 우주선·발사', source: 'confirmed' },
      { text: '별을 찾으러 우주로 출발!', marks: '별을 찾으[러] 우주[로] 출발!', targets: 'ㄹ 찾으러·우주로', source: 'confirmed' },
    ],
    '6+': [
      { text: '시스템 정상! 우주 여행 시작!', marks: '시[스]템 정[상]! 우주 여행 시작!', targets: 'ㅅ 시스템·정상', source: 'confirmed' },
      { text: '신비로운 별을 찾으러 가자!', marks: '신비[로]운 별을 찾으[러] 가자!', targets: 'ㄹ 신비로운·찾으러', source: 'confirmed' },
    ],
  },
  // 아이돌 — 2026-12-01 확정 (singer_4_1 ~ singer_6_2)
  singer: {
    '4': [
      { text: '여러분 사랑해요!', marks: '여[러]분 사[랑]해요!', targets: 'ㄹ 여러분·사랑해요', source: 'confirmed' },
      { text: '같이 노래해요!', marks: '같이 노[래]해요!', targets: 'ㄹ 노래해요', source: 'confirmed' },
    ],
    '5': [
      { text: '여러분 오래 기다리셨죠?', marks: '여[러]분 오[래] 기다[리]셨죠?', targets: 'ㄹ 여러분·오래·기다리셨죠', source: 'confirmed' },
      { text: '그럼 새 노래 소개할게요!', marks: '그[럼] [새] 노[래] [소]개할게요!', targets: 'ㄹ 그럼·노래 · ㅅ 새·소개할게요', source: 'confirmed' },
    ],
    '6+': [
      { text: '여러분 준비됐나요?', marks: '여[러]분 준비됐나요?', targets: 'ㄹ 여러분', source: 'confirmed' },
      { text: '그럼 소리 크게 질러 주세요!', marks: '그[럼] [소][리] 크게 질러 주[세]요!', targets: 'ㄹ 그럼·소리 · ㅅ 소리·주세요', source: 'confirmed' },
    ],
  },
  // 크리에이터 — 2026-12-01 확정 (creator_4_1 ~ creator_6_2 · 확정 목록에는 "콘텐츠크리에이터")
  creator: {
    '4': [
      { text: '여러분 반가워요!', marks: '여[러]분 반가워요!', targets: 'ㄹ 여러분', source: 'confirmed' },
      { text: '그럼 영상 시작할게요!', marks: '그[럼] 영상 시작할게요!', targets: 'ㄹ 그럼', source: 'confirmed' },
    ],
    '5': [
      { text: '안녕하세요 여러분!', marks: '안녕하[세]요 여[러]분!', targets: 'ㅅ 안녕하세요 · ㄹ 여러분', source: 'confirmed' },
      { text: '새로운 영상이 나왔어요!', marks: '새[로]운 영[상]이 나왔어요!', targets: 'ㄹ 새로운 · ㅅ 영상이', source: 'confirmed' },
    ],
    '6+': [
      { text: '여러분, 새로운 영상이 나왔어요!', marks: '여[러]분, [새][로]운 영[상]이 나왔어요!', targets: 'ㄹ 여러분·새로운 · ㅅ 새로운·영상이', source: 'confirmed' },
      { text: '구독이랑 좋아요, 부탁해요!', marks: '구독이[랑] 좋아요, 부탁해요!', targets: 'ㄹ 구독이랑', source: 'confirmed' },
    ],
  },
}

function turnOf(def: SentenceDef): ScenarioTurn {
  // 어느 나이든 문장 전체를 한 번에 말한다 (2026-11-24 만 4세 끊기 없앰) — 구간은 늘 하나
  const parts: LinePart[] = [{ text: def.text }]
  return {
    line: { text: def.text, parts, targets: targets(def.targets), marked: markedText(def.marks), source: def.source ?? 'draft' },
  }
}

export function scenarioFor(job: JobId, ageGroup: AgeGroup): Scenario {
  const defs = SENTENCES[job][ageGroup]
  return { job, ageGroup, turns: [turnOf(defs[0]), turnOf(defs[1])] }
}

/** 시나리오의 타깃 문장 2개 — 리포트 「오늘 말한 문장」 · 서버 lines */
export function targetLinesFor(job: JobId, ageGroup: AgeGroup): string[] {
  return scenarioFor(job, ageGroup).turns.map((t) => t.line.text)
}
