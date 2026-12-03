/**
 * src/main/phoneme.ts — 소리 하나의 판정 (개수 비율)
 *
 * 2026-12-02 PR #5 (백엔드 담당): "있다/없다"가 아니라 **개수 비율**로 본다 —
 *   받아쓰기에 나온 개수 ÷ 목표 문장에 나와야 할 개수가 기준 이상이면 '잘 인식됨', 미만이면 '다르게 인식됨',
 *   나와야 할 개수가 0이면 '살펴보지 못함'.
 * 2026-12-03 (PR #5를 문장마다 판정과 맞춤 — 사용자 "백엔드 방식이 기준 · 문장마다 보는 것은 좋다"):
 *   모음 사이 ㄹ을 세는 규칙과 "비율로 본다"는 PR #5 그대로다. **PR #5와 달라진 것은 여섯 가지** —
 *   ㅅ · ㅆ 세기(ㅆ으로 받아써진 것은 ㅅ으로 세지 않음 · "발사"만 예외 — sidecar.py) ·
 *   세는 범위(문장마다 · 목표 낱말이 든 문장만 · 문장 첫 글자 빼기) · 게이트에 걸린 문장 · 문장별 상한 · 보조 소리 빼기 · 기준값(0.67 → 1/2 · 2026-12-03 사용자 확정).
 *   · 문장마다 사이드카(analyze_line)가 준 개수(나온 개수 · 그 문장에 나와야 할 개수)를 소리별로 더해 비율을 낸다
 *   · **분모는 두 문장 전체다** (2026-12-03 사용자 확정 · 기획자 판정 규칙과 같다 · PR #5도 두 문장 전체였다) —
 *     말하지 않은 문장 · 받아쓰기가 없는 문장(무음 · 시간 초과)도 나와야 할 개수에 넣고 나온 개수는 0이다.
 *     한 문장도 받아쓰지 못하면 살펴본 소리가 모두 '다르게 인식됨'이다 ('살펴보지 못함'으로 따로 나누지 않는다).
 *     처음에는 받아쓰기가 있는 문장만 분모에 넣었다 — 그때로 되돌리지 않는다
 *   · 문장 게이트에 걸린 문장(목표 문장과 많이 다르게 받아써짐)은 나온 개수를 0으로 센다
 *     — PR #2 "개선 8"(게이트 실패 = 다르게 인식됨)을 개수로 옮긴 것. 이 뜻은 분석 로직 확정 때 다시 정한다 (SPEC T-4)
 *     ⚠️ 그래서 한 문장을 되풀이하거나 끝에 말이 덧붙어 받아써져도(글자가 많이 늘면 게이트에 걸린다) 그 문장은 0개가 되고,
 *     다른 문장을 잘 말했어도 합친 비율이 모자라 '다르게 인식됨'이 될 수 있다 (전에는 잘 말한 문장이 하나 있으면 '잘 인식됨')
 *   · 한 문장에서 나온 개수는 그 문장에 나와야 할 개수까지만 센다 — 같은 소리를 여러 번 말해 다른 문장의 빠진 소리를 메우지 못하게
 *   · 보조 소리(받침 ㄹ · ㅣ 앞 ㅅ)는 세지 않는다 (2026-12-02 확정 문장 표 — 판정하지 않는 소리)
 *   · 소리마다 **그 소리의 목표 낱말이 든 문장**(확정 문장 표 — jobs.ts targets)만 센다 — 사이드카는 위치를 보지 않고
 *     글자만 세므로, 목표 낱말이 없는 문장의 같은 글자(예: "기다리셨죠"의 ㅅ)까지 세면 표에 없는 소리를 판정하게 된다
 *
 * ⚠️ 개수 · 비율은 판정에만 쓴다 — 화면 · 서버 · 보호자 리포트 어디에도 내보내지 않는다 (CLAUDE.md 금지사항 7 · 9).
 * 이 파일은 Electron을 쓰지 않는다 (순수 계산 — 따로 돌려 볼 수 있게).
 */

import type { ScenarioTurn, SoundObservation, SoundResult, TargetSound } from '../shared/types'

/** 사이드카가 소리 종류마다 주는 개수 (sidecar.py `_jamo_check`) */
export interface PhonemeCount {
  /** 받아쓰기에 나온 개수 */
  detected: number
  /** 비교한 목표 문장에 나와야 할 개수 */
  expected: number
}

/** 문장 하나의 판정 (sidecar.py analyze_line) 가운데 여기서 쓰는 것 */
export interface LineJudgement {
  /** 문장 게이트 실패 — 목표 문장과 많이 다르게 받아써졌다 */
  retry: boolean
  phonemes: Record<string, PhonemeCount>
}

/**
 * 살펴볼 소리 → 사이드카의 소리 종류 (2026-12-02 확정 문장 표)
 *   ㄹ   : 모음사이ㄹ
 *   ㅅ·ㅆ: 다른모음앞ㅅㅆ (모음 앞 ㅅ·ㅆ — 만 4세는 targetSoundsFor에 없다)
 *          2026-12-03: 사이드카는 ㅅ만 센다 ("싸람"은 세지 않음) · ㅆ은 소리가 [발싸]인 "발사"만
 */
const PHONEME_KEY: Record<TargetSound, string> = {
  ㄹ: '모음사이ㄹ',
  'ㅅ·ㅆ': '다른모음앞ㅅㅆ',
}

/**
 * '잘 인식됨' 기준 — 나온 개수 ÷ 나와야 할 개수 ≥ 1/2 (절반 이상 · "2개 중 1개면 잘 인식됨" — 2026-12-03 사용자 확정).
 * 기획자 판정 규칙(다름이 절반을 넘어야 인식 안 됨 · 딱 절반은 괜찮음)과 같은 기준이다. 예전 2/3(PR #5는 0.67)이면
 * 나와야 할 소리가 2개인 칸(직업 × 연령 × 소리 20칸 중 12칸)은 하나만 틀려도 '다르게 인식됨'이 되고 3개인 칸은 안 됐다.
 * 소수로 나누지 않고 곱해서 비교한다 (딱 절반을 정확히 가르려고).
 */
const WELL_NUMERATOR = 1
const WELL_DENOMINATOR = 2

/**
 * 사이드카 응답의 phonemes를 확인해 돌려준다 — 값마다 `{ detected: 숫자, expected: 숫자 }`여야 한다.
 * 예전 사이드카(값이 true / false — "있다/없다")가 답하면 아래 judgeSound가 전부 '살펴보지 못함'으로 읽어
 * 아무 표시 없이 빈 리포트가 나간다. 그래서 모양이 다르면 여기서 던진다 (분석 실패 — P-07은 분석 없이 인쇄로 넘어간다).
 * 설정이 없는 직업 · 연령의 빈 값({})은 그대로 통과한다.
 */
export function parsePhonemeCounts(value: unknown): Record<string, PhonemeCount> {
  if (value === undefined || value === null) return {}
  const isCount = (v: unknown): v is PhonemeCount =>
    typeof v === 'object' &&
    v !== null &&
    typeof (v as PhonemeCount).detected === 'number' &&
    typeof (v as PhonemeCount).expected === 'number'
  if (typeof value !== 'object' || Array.isArray(value) || !Object.values(value).every(isCount)) {
    throw new Error('사이드카의 소리 판정 모양이 다르다 (개수가 아니다) — 사이드카를 다시 만든다: npm run sidecar:build')
  }
  return value as Record<string, PhonemeCount>
}

/** 사이드카가 준 값을 0 이상의 정수로 — 모양이 다르면 0 */
function asCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

/**
 * 소리 하나의 결과 — 문장들의 판정을 받아 개수를 더한다.
 * @param lines 그 소리의 목표 낱말이 든 문장 **전부**의 판정 (받아쓰기가 없는 문장은 나온 개수 0)
 */
export function judgeSound(lines: readonly LineJudgement[], sound: TargetSound): SoundResult {
  const key = PHONEME_KEY[sound]
  let detected = 0
  let expected = 0
  for (const line of lines) {
    const count = line.phonemes[key]
    if (!count) continue
    const want = asCount(count.expected)
    if (want === 0) continue // 이 문장에는 이 소리가 없다
    expected += want
    if (line.retry) continue // 문장 게이트 실패 — 나온 개수 0
    detected += Math.min(asCount(count.detected), want)
  }
  if (expected === 0) return 'skipped'
  return detected * WELL_DENOMINATOR >= expected * WELL_NUMERATOR ? 'well' : 'different'
}

/**
 * 회차의 관찰 결과 — 소리마다, 그 소리의 목표 낱말이 든 문장을 두 문장 통틀어 센다.
 * @param turns 시나리오의 문장들 (jobs.ts scenarioFor)
 * @param sounds 살펴볼 소리 (jobs.ts targetSoundsFor — 만 4세는 ㄹ만)
 * @param judgedByTurn 문장 번호 → 그 문장의 판정. 받아쓰기가 없는 문장도 (나온 개수 0으로) 들어 있다.
 *   **비어 있으면** 한 문장도 받아쓰지 못한 회차다 — 사이드카에 묻지 않았고, 나온 개수가 0이라 모두 '다르게 인식됨'이다
 * @param spokenTurns 받아쓰기가 있는 문장 번호 — 낱말(word)을 고를 때만 쓴다
 */
export function observeSounds(
  turns: readonly ScenarioTurn[],
  sounds: readonly TargetSound[],
  judgedByTurn: ReadonlyMap<number, LineJudgement>,
  spokenTurns: ReadonlySet<number>,
): SoundObservation[] {
  return sounds.map((sound) => {
    // 이 소리의 목표 낱말이 든 문장 — 두 문장 통틀어
    const targets = turns.flatMap((turn, i) => {
      const word = turn.line.targets.find((t) => t.sound === sound)?.word
      return word !== undefined ? [{ i, word }] : []
    })
    let result: SoundResult
    if (targets.length === 0) result = 'skipped' // 이 소리가 든 문장이 없다 (지금 문장 표에는 없는 경우)
    else if (judgedByTurn.size === 0) result = 'different'
    else {
      const lines = targets.map(({ i }) => {
        const judged = judgedByTurn.get(i)
        // 빠진 문장을 조용히 건너뛰면 분모가 줄어 결과가 후해진다 — 분석 실패로 던진다
        if (!judged) throw new Error(`문장 ${i + 1}의 판정이 없습니다`)
        return judged
      })
      result = judgeSound(lines, sound)
    }
    // 낱말은 말한 문장의 것을 먼저 — 말한 문장이 없으면 첫 목표 낱말
    const word = (targets.find((t) => spokenTurns.has(t.i)) ?? targets[0])?.word
    return { sound, ...(word ? { word } : {}), result }
  })
}
