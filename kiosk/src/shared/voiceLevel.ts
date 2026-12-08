/**
 * shared/voiceLevel.ts — 말소리 기준 계산 (2026-12-07 · 0.2.16 · V2_BUILD_CHECKLIST 13단계)
 *
 * 화면(renderer p05/voiceRecorder · P-05 게이지 · D-01 목소리 크기)과 받아쓰기 전 무음 검사(main acoustic)가
 * **같은 규칙**을 쓰도록 한곳에 둔다:
 *   1. 소리 크기는 낮은 소리를 걸러 낸 뒤 잰다 (LEVEL_HPF_* — 화면은 WebAudio BiquadFilterNode, main은 highpass())
 *   2. 바닥 = 소리 크기들의 아래 VOICE_FLOOR_PERCENTILE (lowPercentile)
 *   3. 바닥 → 말소리 기준 · "크게" 기준 (voiceThresholds)
 */

import {
  LEVEL_HPF_HZ,
  LEVEL_HPF_STAGES,
  VOICE_FLOOR_MARGIN_DB,
  VOICE_FLOOR_MIN_SAMPLES,
  VOICE_FLOOR_PERCENTILE,
  VOICE_LOUD_DB,
  VOICE_LOUD_MARGIN_DB,
  VOICE_START_DB,
  VOICE_START_MAX_DB,
  VOICE_START_MIN_DB,
} from './constants'

/** 2차 버터워스의 Q (선형) */
export const HPF_Q = Math.SQRT1_2
/**
 * WebAudio BiquadFilterNode는 highpass의 Q를 **dB**로 받는다 (Web Audio API 명세 — lowpass/highpass만 그렇다).
 * 선형 0.707을 그대로 넣으면 다른 모양의 필터가 된다.
 */
export const HPF_Q_WEBAUDIO_DB = 20 * Math.log10(HPF_Q)

export interface VoiceThresholds {
  /** 잰 바닥 잡음 (dBFS) — 모르면 null */
  floorDb: number | null
  /** 이보다 크면 말소리 */
  startDb: number
  /** 말한 부분 중 가장 큰 소리가 이보다 작으면 "작게" */
  loudDb: number
}

/** 바닥 → 기준. 바닥을 모르면 VOICE_START_DB · VOICE_LOUD_DB */
export function voiceThresholds(floorDb: number | null): VoiceThresholds {
  const startDb =
    floorDb === null
      ? VOICE_START_DB
      : Math.min(VOICE_START_MAX_DB, Math.max(VOICE_START_MIN_DB, floorDb + VOICE_FLOOR_MARGIN_DB))
  return { floorDb, startDb, loudDb: Math.max(VOICE_LOUD_DB, startDb + VOICE_LOUD_MARGIN_DB) }
}

/** 값들의 아래 p (0~1) 자리 — VOICE_FLOOR_MIN_SAMPLES개보다 적으면 null */
export function lowPercentile(values: ArrayLike<number>, p = VOICE_FLOOR_PERCENTILE): number | null {
  if (values.length < VOICE_FLOOR_MIN_SAMPLES) return null
  const sorted = Array.from(values).sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!
}

/** RBJ 고역 2차 필터 계수 (a0으로 나눈 값) */
function highpassCoefficients(sampleRate: number, hz: number, q: number): [number, number, number, number, number] {
  const w0 = (2 * Math.PI * hz) / sampleRate
  const cos = Math.cos(w0)
  const alpha = Math.sin(w0) / (2 * q)
  const a0 = 1 + alpha
  return [(1 + cos) / 2 / a0, -(1 + cos) / a0, (1 + cos) / 2 / a0, (-2 * cos) / a0, (1 - alpha) / a0]
}

/**
 * 소리 크기를 잴 때 쓰는 고역 필터 (main용 — 화면은 같은 값의 BiquadFilterNode를 쓴다).
 * 새 배열을 돌려준다 — 원래 녹음은 바꾸지 않는다.
 */
export function highpass(pcm: Float32Array, sampleRate: number): Float32Array {
  const [b0, b1, b2, a1, a2] = highpassCoefficients(sampleRate, LEVEL_HPF_HZ, HPF_Q)
  let x: Float32Array = pcm
  for (let stage = 0; stage < LEVEL_HPF_STAGES; stage++) {
    const y = new Float32Array(x.length)
    let x1 = 0
    let x2 = 0
    let y1 = 0
    let y2 = 0
    for (let i = 0; i < x.length; i++) {
      const x0 = x[i]!
      const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
      y[i] = y0
      x2 = x1
      x1 = x0
      y2 = y1
      y1 = y0
    }
    x = y
  }
  return x
}
