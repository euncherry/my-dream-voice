/**
 * src/main/analysis.ts — 정밀 분석 (sidecar.py 음소 판정 + 음향 측정)
 *
 * mock/analysis.ts를 교체한다. 시그니처는 그대로:
 *   (AnalysisInput) => Promise<AnalysisOutput>
 *
 * 음향 측정(measureWavFile)은 그대로 Node에서 실측하고,
 * 음소 판정(ㅅ·ㅆ·ㄹ 인식 여부)은 sidecar.py의 analyze_line 명령으로 처리한다.
 *
 * 2026-12-02 — **문장마다 따로 사이드카에 보낸다.** 전에는 받아쓴 글자를 다 이어 두 문장 전체와 비교했다. 그러면 한 문장만
 * 받아써진 회차(다른 문장은 무음 · 받아쓰기 시간 초과)는 CER이 0.5 안팎이 되어 문장 게이트(2026-12-03부터 판정에 쓰지 않는다)에 걸리고,
 * 잘 말한 문장의 소리까지 '다르게 인식됨'으로 보호자 리포트에 나갔다. 지금은:
 *   · 문장마다 그 문장 하나와 비교한다
 *   · 2026-12-03 사용자 확정 — **분모는 두 문장 전체**: 받아쓰기가 없는 문장도 빈 글자로 사이드카에 보내
 *     나와야 할 개수를 받는다 (나온 개수 0). 전에는 받아쓰기가 있는 문장만 보냈다
 *   · 받아쓰기가 하나도 없으면 사이드카를 부르지 않는다 — 나온 개수가 0이라 전부 '다르게 인식됨'(different)이다
 *     (받아쓰기가 안 되는 기계에서 분석까지 실패해 네컷 · 메일이 못 나가는 일이 없게)
 *
 * 2026-12-03 — **판정은 개수 비율** (PR #5 · 백엔드 담당 — main에 합쳐짐). 사이드카가 문장마다 "나온 개수 · 그 문장에
 *   나와야 할 개수"를 주고, 소리마다 두 문장의 개수를 더해 비율을 낸다 (phoneme.ts `observeSounds` · `judgeSound`).
 *   모음 사이 ㄹ을 세는 규칙과 "비율로 본다"는 PR #5 그대로다. 달라진 것 — ㅆ은 ㅅ으로 세지 않음("발사"만 예외) ·
 *   세는 범위(문장마다 · 목표 낱말이 든 문장만 · 문장 첫 글자 빼기) · 문장 게이트를 쓰지 않음(CER은 다시 말하기에만) · 문장별 상한 · 보조 소리 빼기 · 기준값(0.67 → 1/2)
 *   (phoneme.ts 머리말).
 *   개수는 판정에만 쓴다 — 서버로 보내지 않고 리포트에도 넣지 않는다 (CLAUDE.md 금지사항 9). 살펴볼 소리는 그대로다.
 */

import { app } from 'electron'
import { measureWavFile } from './acoustic'
import { observeSounds } from './phoneme'
import { sendAnalyzeLine, transcribeForAnalysis, type AnalyzeResult } from './stt'
import { scenarioFor, targetSoundsFor } from '../shared/jobs'
import type { AnalysisInput, AnalysisOutput, ObservationResult, SpeechLine, SpeechPart, SttResult } from '../shared/types'

/**
 * 2026-12-06 — P-05에서 받아쓰기가 제한 시간(STT_MAX_WAIT_MS 8초) 안에 안 끝나면 그 녹음은 글자 없이 넘어온다
 * (다시 말하기도 시키지 않는다 — 아이를 기다리게 하지 않으려고). 전에는 그대로 '나온 개수 0'이 되어, 잘 말했어도
 * 보호자 리포트에 '잘 인식되지 않았어요'로 나갈 수 있었다. 이제 녹음은 있는데 글자가 없는 구간은 여기서 한 번 더 받아쓴다.
 *   · 받아쓴 적이 있는 구간(글자가 빈 칸이어도 — 개발용 [실패])은 다시 받아쓰지 않는다. `transcript === undefined`만
 *   · 무음으로 나오거나 실패하면 지금처럼 글자 없이 둔다 (분석 자체는 실패시키지 않는다)
 *   · B는 분석이 끝나야 인쇄한다 — 다시 받아쓰기 전체를 RETRANSCRIBE_BUDGET_MS 안에서만 한다. 한 번 실패하거나 시간이 다 되면
 *     남은 구간은 건너뛴다 (사이드카가 느리거나 아직 뜨는 중이라는 뜻이라 또 기다려도 늦기만 하다)
 *   · 첫 분석이 실패해 인쇄하면서 한 번 더 분석할 때는 첫 번째에 다시 받아쓴 결과를 그대로 쓴다 (같은 녹음을 또 받아쓰지 않게)
 */
const RETRANSCRIBE_BUDGET_MS = 15_000
/** 이보다 시간이 덜 남았으면 시작하지 않는다 (받아쓰기 한 번이 보통 2초 안팎) */
const RETRANSCRIBE_MIN_LEFT_MS = 2_000
/** 녹음 경로 → 다시 받아쓴 결과. 최근 몇 개만 둔다 (한 회차에 많아야 2개) */
const retranscribed = new Map<string, SttResult>()
const RETRANSCRIBED_KEEP = 8

async function fillMissingTranscripts(speech: SpeechLine[]): Promise<SpeechLine[]> {
  const deadline = Date.now() + RETRANSCRIBE_BUDGET_MS
  let gaveUp = false
  const out: SpeechLine[] = []
  for (const [i, line] of speech.entries()) {
    const parts: SpeechPart[] = []
    for (const [j, p] of line.parts.entries()) {
      if (!p.wav || p.transcript !== undefined) {
        parts.push(p)
        continue
      }
      const name = `문장 ${i + 1}-${j + 1}`
      let r = retranscribed.get(p.wav)
      if (!r) {
        const left = deadline - Date.now()
        if (gaveUp || left < RETRANSCRIBE_MIN_LEFT_MS) {
          gaveUp = true
          console.warn(`[analysis] ${name} 다시 받아쓰기 건너뜀 — 시간이 없다`)
          parts.push(p)
          continue
        }
        try {
          r = await transcribeForAnalysis({ wavPath: p.wav, targetText: p.text }, left)
        } catch (e) {
          gaveUp = true
          console.warn(`[analysis] ${name} 다시 받아쓰기 실패 — ${(e as Error).message}`)
          parts.push(p)
          continue
        }
        retranscribed.set(p.wav, r)
        while (retranscribed.size > RETRANSCRIBED_KEEP) retranscribed.delete(retranscribed.keys().next().value!)
      }
      console.log(
        `[analysis] ${name} 다시 받아쓰기 — ${r.silent ? '무음' : `CER=${r.cer?.toFixed(3)}`} (${r.elapsedMs}ms)`,
      )
      parts.push(r.silent ? p : { ...p, transcript: r.transcript, cer: r.cer })
    }
    out.push({ ...line, parts })
  }
  return out
}

export async function runAnalysis(input: AnalysisInput): Promise<AnalysisOutput> {
  const startedAt = Date.now()
  // 개발 실행만 — 개발용 띠 "MOCK 분석: 분석 실패"로 P-07 분석 실패 갈래(인쇄하면서 한 번 더 · 하루 한도면 두 번 실패 뒤 인쇄)를 확인한다.
  // 진짜 분석으로 바뀐 뒤 이 버튼이 어디에도 닿지 않던 것을 다시 이었다 (2026-12-09). 설치판은 이 값을 보지 않는다
  if (!app.isPackaged && input.scenario === 'fail') {
    await new Promise((resolve) => setTimeout(resolve, 800))
    throw new Error('개발용: 분석 실패 흉내 (개발용 띠 MOCK 분석 = 분석 실패)')
  }
  const speech = await fillMissingTranscripts(input.speech)

  const wavs = speech.flatMap((line) => line.parts.flatMap((p) => (p.wav ? [p.wav] : [])))
  const speechFeatures = await Promise.all(wavs.map((path, i) => measureWavFile(path, i)))

  const turns = scenarioFor(input.job, input.ageGroup).turns
  const sounds = targetSoundsFor(input.ageGroup)

  const transcripts = turns.map((_, i) =>
    (speech[i]?.parts ?? [])
      .map((p) => p.transcript?.trim())
      .filter(Boolean)
      .join(' '),
  )
  const spokenTurns = new Set(transcripts.flatMap((t, i) => (t ? [i] : [])))

  // 문장마다 — 받아쓰기가 없는 문장도 (빈 글자로) 물어 나와야 할 개수를 받는다. 한 문장도 없으면 묻지 않는다
  const judgedByTurn = new Map<number, AnalyzeResult>()
  for (const [i, transcript] of spokenTurns.size > 0 ? transcripts.entries() : []) {
    const judged = await sendAnalyzeLine(i, transcript, input.job, input.ageGroup)
    judgedByTurn.set(i, judged)
    // retry · CER은 로그에만 남긴다 — 소리 판정에는 쓰지 않는다 (phoneme.ts)
    // ⚠️ 받아쓴 글자는 설치판 로그에 쓰지 않는다 (아이 말 — 보관 · 삭제 규칙 밖에 남는다)
    console.log(
      `[analysis] 문장 ${i + 1} retry=${judged.retry} CER=${judged.cer} phonemes=${JSON.stringify(judged.phonemes)}` +
        (app.isPackaged ? '' : ` transcript="${transcript}"`),
    )
  }
  if (judgedByTurn.size === 0) console.log('[analysis] 받아쓰기가 없다 — 나온 소리 0개')

  // 소리마다 — 그 소리의 목표 낱말이 든 문장의 개수를 두 문장 통틀어 더해 비율로 본다 (phoneme.ts)
  const observations = observeSounds(turns, sounds, judgedByTurn, spokenTurns)

  const observation: ObservationResult = {
    type: 'reference',
    diagnostic: false,
    sounds: observations,
  }

  return { speechFeatures, observation, speech, elapsedMs: Date.now() - startedAt }
}
