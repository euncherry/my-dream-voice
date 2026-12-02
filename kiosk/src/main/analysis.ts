/**
 * src/main/analysis.ts — 정밀 분석 (sidecar.py 음소 판정 + 음향 측정)
 *
 * mock/analysis.ts를 교체한다. 시그니처는 그대로:
 *   (AnalysisInput) => Promise<AnalysisOutput>
 *
 * 음향 측정(measureWavFile)은 그대로 Node에서 실측하고,
 * 음소 판정(ㅅ·ㅆ·ㄹ 인식 여부)은 sidecar.py의 analyze 명령으로 처리한다.
 */

import { measureWavFile } from './acoustic'
import { sendAnalyze, type PhonemeCount } from './stt'
import { scenarioFor, targetSoundsFor } from '../shared/jobs'
import type {
  AnalysisInput,
  AnalysisOutput,
  ObservationResult,
  SoundObservation,
  SoundResult,
  TargetSound,
} from '../shared/types'

/** 시나리오에서 해당 소리가 든 낱말을 찾는다 (mock/analysis.ts의 wordFor와 동일) */
function wordFor(input: AnalysisInput, sound: TargetSound): string | undefined {
  const turns = scenarioFor(input.job, input.ageGroup).turns
  for (let i = 0; i < turns.length; i++) {
    const recorded = input.speech[i]?.parts.some((p) => p.wav)
    if (!recorded) continue
    const hit = turns[i]!.line.targets.find((t) => t.sound === sound)
    if (hit) return hit.word
  }
  return undefined
}

/**
 * sidecar phonemes → TargetSound 판정
 *   ㄹ: 모음사이ㄹ / 받침ㄹ
 *   ㅅ·ㅆ: 다른모음앞ㅅㅆ / ㅣ앞ㅅㅆ
 *
 * detected / expected >= 0.67 → well, 미만 → different, expected=0 → skipped
 */
function phonemeResult(phonemes: Record<string, PhonemeCount>, sound: TargetSound): SoundResult {
  const keys = sound === 'ㄹ' ? ['모음사이ㄹ', '받침ㄹ'] : ['다른모음앞ㅅㅆ', 'ㅣ앞ㅅㅆ']
  const present = keys.filter((k) => k in phonemes)
  if (present.length === 0) return 'skipped'
  const expected = present.reduce((s, k) => s + phonemes[k]!.expected, 0)
  if (expected === 0) return 'skipped'
  const detected = present.reduce((s, k) => s + phonemes[k]!.detected, 0)
  return detected / expected >= 0.67 ? 'well' : 'different'
}

export async function runAnalysis(input: AnalysisInput): Promise<AnalysisOutput> {
  const startedAt = Date.now()

  const wavs = input.speech.flatMap((line) => line.parts.flatMap((p) => (p.wav ? [p.wav] : [])))
  const speechFeatures = await Promise.all(wavs.map((path, i) => measureWavFile(path, i)))

  const anyRecording = input.speech.some((line) => line.parts.some((p) => p.wav))
  const sounds = targetSoundsFor(input.ageGroup)

  let observations: SoundObservation[]

  if (!anyRecording) {
    observations = sounds.map((sound) => ({ sound, result: 'skipped' as SoundResult }))
  } else {
    const transcript = input.speech
      .flatMap((line) => line.parts)
      .map((p) => p.transcript)
      .filter(Boolean)
      .join(' ')

    const { retry, cer, phonemes } = await sendAnalyze(transcript, input.job, input.ageGroup)
    console.log(`[analysis] transcript="${transcript}" retry=${retry} CER=${cer} phonemes=${JSON.stringify(phonemes)}`)

    observations = sounds.map((sound) => {
      const word = wordFor(input, sound)
      let result: SoundResult
      if (!retry) {
        // 문장 게이트 통과 — 자모 분해 결과 그대로 사용
        result = phonemeResult(phonemes, sound)
      } else {
        // 문장 게이트 실패 (CER 초과) — 개선 8:
        // 자모에서 음소 신호가 있으면 different (skipped보다 정보 있음),
        // 없으면 skipped (판단 불가)
        const jamo = phonemeResult(phonemes, sound)
        result = jamo === 'well' || jamo === 'different' ? 'different' : 'skipped'
      }
      return { sound, ...(word ? { word } : {}), result }
    })
  }

  const observation: ObservationResult = {
    type: 'reference',
    diagnostic: false,
    sounds: observations,
    hasDifferent: observations.some((o) => o.result === 'different'),
    allSkipped: observations.every((o) => o.result === 'skipped'),
  }

  return { speechFeatures, observation, elapsedMs: Date.now() - startedAt }
}
