/**
 * src/shared/jobs.ts — 직업 6종 · 연령 구간 · 관찰 목표음 · 시나리오 데이터 (v2)
 *
 * SPEC.md §3-2 / §5 · PAGE_SPEC P-05 기준.
 *
 * ⚠️ 따라 말할 문장(직업마다 2개 × 만 4 · 5 · 6세 이상 — 2026-11-24 연령마다 다른 문장, 만 4세도 끊지 않는다) · 목표 소리는
 *    우주비행사만 발화 대사 자문 자료 그대로('expert')이고, 나머지는 시나리오 초안(docs/P05_SCENARIO.md)의 **후보**다 (SPEC T-3).
 *    경찰 만 5 · 6세 문장 ①은 SPEC §3-2의 예시 그대로다.
 */

import type {
  AgeGroup,
  ContentSource,
  JobDef,
  JobId,
  LinePart,
  Scenario,
  ScenarioTurn,
  TargetLine,
  TargetSound,
} from './types'

// ────────────────────────────────────────────────────────────
// 직업 6종 (SPEC §5 — 2026-11-18)
// ────────────────────────────────────────────────────────────

export const JOBS: JobDef[] = [
  { id: 'police', label: '경찰', category: 'traditional', placeholderColor: '#3f5aa6' },
  { id: 'astronaut', label: '우주비행사', category: 'future', placeholderColor: '#6b5ce8' },
  { id: 'singer', label: '가수', category: 'traditional', placeholderColor: '#d05ac2' },
  { id: 'creator', label: '크리에이터', category: 'future', placeholderColor: '#4ac2a0' },
  { id: 'doctor', label: '의사', category: 'traditional', placeholderColor: '#4aa3e8' },
  { id: 'roboticist', label: '로봇개발자', category: 'future', placeholderColor: '#7d8a99' },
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
 * 연령 구간별 관찰 목표음 (SPEC §3-2 **임시안** — 이전 구간을 그대로 옮긴 것, 자문 때 확정 · T-3)
 *  - 만 4 · 5세: ㅅ · ㄹ 중심 (ㅆ 제외)
 *  - 만 6세 이상: ㅅ · ㅆ · ㄹ
 */
export function targetSoundsFor(ageGroup: AgeGroup): TargetSound[] {
  return ageGroup === '6+' ? ['ㅅ', 'ㅆ', 'ㄹ'] : ['ㅅ', 'ㄹ']
}

// ────────────────────────────────────────────────────────────
// 시나리오 — 직업 × 연령 → 따라 말할 문장 2개 (docs/P05_SCENARIO.md §2)
// ────────────────────────────────────────────────────────────
//
// 장면 · 캐릭터 대사 · 연습("준비 완료!") 같은 대본은 화면 쪽 renderer/p05/script.ts 에 있다.
// 여기는 리포트 · 분석 · 서버도 같이 쓰는 "따라 말할 문장"만 둔다.
//
// ⚠️ 2026-11-24 — 만 4 · 5 · 6세 이상 **모두 다른 문장**이고, 만 4세도 **끊지 않고 한 번에** 말한다.
//    우주비행사는 자문 자료 그대로('expert'), 경찰 만 5 · 6세 ①은 SPEC §3-2의 예시('spec'), 나머지는 초안('draft' — 사용자가 고칠 예정).

/** "ㅅ 사건 · ㄹ 현장으로·사이렌을" → 목표 소리와 그 소리가 든 낱말 */
function targets(spec: string): TargetLine['targets'] {
  return spec.split(' · ').flatMap((group) => {
    const [sound, words] = group.split(' ') as [TargetSound, string]
    return words.split('·').map((word) => ({ sound, word }))
  })
}

interface SentenceDef {
  text: string
  targets: string
  source?: ContentSource
}

/** 연령마다 문장 ① ② — 만 4 · 5 · 6+ 모두 다른 문장 (2026-11-24) */
type JobSentences = Record<AgeGroup, [SentenceDef, SentenceDef]>

// 2026-11-25 — 전문가 자문 최종 대사로 전면 교체 (sidecar/sidecar.py PHONEME_CHECK 기준)
const SENTENCES: Record<JobId, JobSentences> = {
  police: {
    '4': [
      { text: '도둑 잡으러 출동!', targets: 'ㄹ 잡으러·출동', source: 'expert' },
      { text: '우리가 도와줄게요!', targets: 'ㄹ 우리가·줄게요', source: 'expert' },
    ],
    '5': [
      { text: '저기 수상한 사람 발견!', targets: 'ㅅ 수상한·사람 · ㄹ 사람·발견', source: 'expert' },
      { text: '꼼짝 마라 손 들어!', targets: 'ㅅ 손', source: 'expert' },
    ],
    '6+': [
      { text: '본부 수상한 사람을 발견했다!', targets: 'ㅅ 수상한·사람을 · ㄹ 사람을', source: 'expert' },
      { text: '꼼짝 마라 두 손 위로 올려!', targets: 'ㅅ 손 · ㄹ 올려', source: 'expert' },
    ],
  },
  astronaut: {
    '4': [
      { text: '우주로 날아가자!', targets: 'ㄹ 우주로', source: 'expert' },
      { text: '별나라로 출발!', targets: 'ㄹ 별나라로·출발', source: 'expert' },
    ],
    '5': [
      { text: '우주선 발사 준비 끝!', targets: 'ㅅ 우주선·발사', source: 'expert' },
      { text: '별을 찾으러 우주로 출발!', targets: 'ㄹ 찾으러·우주로·별을·출발', source: 'expert' },
    ],
    '6+': [
      { text: '시스템 정상 우주 여행 시작!', targets: 'ㅅ 시스템·정상·시작', source: 'expert' },
      { text: '신비로운 별을 찾으러 가자!', targets: 'ㄹ 신비로운·찾으러', source: 'expert' },
    ],
  },
  singer: {
    '4': [
      { text: '여러분 사랑해요!', targets: 'ㄹ 여러분·사랑해요', source: 'expert' },
      { text: '같이 노래해요!', targets: 'ㄹ 노래해요', source: 'expert' },
    ],
    '5': [
      { text: '여러분 오래 기다리셨죠!', targets: 'ㄹ 여러분·오래·기다리셨죠 · ㅅ 기다리셨죠', source: 'expert' },
      { text: '그럼 새 노래 소개할게요!', targets: 'ㄹ 그럼·노래 · ㅅ 새·소개할게요', source: 'expert' },
    ],
    '6+': [
      { text: '여러분 준비됐나요?', targets: 'ㄹ 여러분', source: 'expert' },
      { text: '그럼 소리 크게 질러 주세요!', targets: 'ㄹ 그럼·소리·질러 · ㅅ 소리·주세요', source: 'expert' },
    ],
  },
  creator: {
    '4': [
      { text: '여러분 반가워요!', targets: 'ㄹ 여러분', source: 'expert' },
      { text: '그럼 영상 시작할게요!', targets: 'ㄹ 그럼 · ㅅ 시작할게요', source: 'expert' },
    ],
    '5': [
      { text: '안녕하세요 여러분!', targets: 'ㄹ 여러분', source: 'expert' },
      { text: '새로운 영상이 나왔어요!', targets: 'ㄹ 새로운 · ㅅ 새로운·영상이', source: 'expert' },
    ],
    '6+': [
      { text: '여러분 새로운 영상이 나왔어요!', targets: 'ㄹ 여러분·새로운 · ㅅ 새로운·영상이', source: 'expert' },
      { text: '구독이랑 좋아요 부탁해요!', targets: 'ㄹ 구독이랑', source: 'expert' },
    ],
  },
  doctor: {
    '4': [
      { text: '머리가 아파요!', targets: 'ㄹ 머리가', source: 'expert' },
      { text: '그럼 약을 줄게요!', targets: 'ㄹ 그럼·약을·줄게요', source: 'expert' },
    ],
    '5': [
      { text: '어디가 아파서 왔어요?', targets: 'ㅅ 아파서', source: 'expert' },
      { text: '청진기로 소리 들어 볼게요!', targets: 'ㄹ 청진기로·소리·볼게요 · ㅅ 소리', source: 'expert' },
    ],
    '6+': [
      { text: '환자분 진찰 시작할게요!', targets: 'ㅅ 시작할게요', source: 'expert' },
      { text: '청진기로 숨소리 들어 볼게요!', targets: 'ㄹ 청진기로·숨소리 · ㅅ 숨소리', source: 'expert' },
    ],
  },
  roboticist: {
    '4': [
      { text: '이제 앞으로 출발!', targets: 'ㄹ 앞으로·출발', source: 'expert' },
      { text: '이리로 따라와!', targets: 'ㄹ 이리로·따라와', source: 'expert' },
    ],
    '5': [
      { text: '첫 번째 명령 시작!', targets: 'ㄹ 명령 · ㅅ 시작', source: 'expert' },
      { text: '이제 스스로 앞으로 가!', targets: 'ㄹ 스스로·앞으로 · ㅅ 스스로', source: 'expert' },
    ],
    '6+': [
      { text: '시스템 준비 완료 테스트 시작!', targets: 'ㅅ 시스템·시작', source: 'expert' },
      { text: '오른손 들고 스스로 걸어 봐!', targets: 'ㄹ 오른손·스스로 · ㅅ 오른손·스스로', source: 'expert' },
    ],
  },
}

function turnOf(def: SentenceDef): ScenarioTurn {
  // 어느 나이든 문장 전체를 한 번에 말한다 (2026-11-24 만 4세 끊기 없앰) — 구간은 늘 하나
  const parts: LinePart[] = [{ text: def.text }]
  return {
    line: { text: def.text, parts, targets: targets(def.targets), source: def.source ?? 'draft' },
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
