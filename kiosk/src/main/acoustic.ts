/**
 * src/main/acoustic.ts — 발화 음향 특성 (진폭 · 무음 비율 · 음도 변동)
 *
 * 처음에는 추천 직업(SPEC T-1 후보 B — 음향 특성 기반 중립 매칭)에 쓰려던 값이다. 추천 직업은 v2에서 없어졌고(T-1 종료),
 * 지금은 녹음 상태 확인에만 쓴다.
 *
 * ⚠️ 여기서 내는 값은 **녹음 품질·기술 지표**다. 아동을 평가하는 점수가 아니다.
 *    - 보호자 리포트에 넣지 않는다 (CLAUDE.md 금지사항 9)
 *    - 음도는 수치가 아니라 범주형 요약(stable / varied / unknown)으로만 낸다
 *    - 용도: 무음 · 클리핑 확인 (P-05 받아쓰기 전 무음 검사 — isSilent · D-01 녹음 표)
 *
 * 무거운 계산이라 메인 프로세스에 둔다 (CLAUDE.md 금지사항 2).
 */

import { readFile } from 'node:fs/promises'
import { VOICE_MIN_MS } from '../shared/constants'
import { highpass, lowPercentile, voiceThresholds } from '../shared/voiceLevel'
import type { PitchSummary, SpeechFeature } from '../shared/types'

/** 프레임 RMS가 이보다 작으면 무음으로 본다 (Float32 -1..1 기준) — 임시 임계값 */
const SILENCE_RMS = 0.01
/** 전체 RMS가 이보다 작으면 분석에 쓰기 어렵다 — 임시 임계값 */
const USABLE_MIN_RMS = 0.02
/** 무음 비율이 이 이상이면 재시도 대상 */
const USABLE_MAX_SILENCE = 0.6
/** 피크가 이 이상이면 클리핑 */
const CLIP_PEAK = 0.99
/**
 * P-05 받아쓰기 전 무음 검사 — 말소리 기준보다 큰 20ms 조각을 "소리 난" 조각으로 세고(soundMs), 다 합쳐 SOUND_MIN_MS보다 짧으면 무음.
 * **화면(녹음기)과 같은 규칙** (shared/voiceLevel.ts):
 *   2026-12-06: 기준을 화면과 같게(-45dBFS · 150ms) — 전에는 -40dB · 200ms라 작게 말하면 게이지는 차는데 여기서 버려졌다.
 *   2026-12-07: 기준이 **바닥 잡음을 따라 움직인다** — 낮은 소리(150Hz 아래)를 걸러 낸 뒤, 그 녹음의 20ms 크기 중 아래 10%를
 *     바닥으로 보고 바닥 + 10dB(-48 ~ -33dB 사이 — 12-07 하한 -45 → -48). 키오스크 바닥 잡음(-35~-47dB)이 고정 -45dB를 넘어 soundMs가 늘 녹음 전체였다.
 *     녹음은 말이 끝난 뒤 1초 조용함을 담고 끝나므로 아래 10%는 보통 바닥이다. 거른 소리는 재는 데만 쓰고 저장 WAV는 그대로다.
 *   무음 비율 · 쓸 만한가 · 음도(D-01 표용)는 그대로 SILENCE_RMS(0.01)로 본다.
 * 뒤에 받아쓰기 프로그램(faster-whisper)의 무음 걸러내기(VAD)가 한 번 더 본다.
 */
const SOUND_MIN_MS = VOICE_MIN_MS

/** 음도 추정 범위 — 아동 음성 80~400Hz */
const F0_MIN_HZ = 80
const F0_MAX_HZ = 400
/** 자기상관 정규화 피크가 이보다 커야 유성음으로 본다 */
const VOICED_MIN_CORR = 0.5
/** 유성음 프레임이 비무음 프레임의 이 비율보다 적으면 unknown */
const VOICED_MIN_RATIO = 0.3
/** 변동계수(std/mean) 경계 — 이하면 stable */
const STABLE_MAX_CV = 0.15

const FRAME_MS = 40
const HOP_MS = 20

function rms(x: Float32Array, start = 0, end = x.length): number {
  let sum = 0
  for (let i = start; i < end; i++) sum += x[i]! * x[i]!
  const n = end - start
  return n > 0 ? Math.sqrt(sum / n) : 0
}

/**
 * 프레임 단위 자기상관으로 F0를 추정하고, 변동을 범주로 요약한다.
 * 정밀 피치 트래커가 아니다 — "안정적인가 / 변화가 큰가"만 본다.
 */
function pitchSummary(pcm: Float32Array, sampleRate: number): PitchSummary {
  const frame = Math.round((sampleRate * FRAME_MS) / 1000)
  const hop = Math.round((sampleRate * HOP_MS) / 1000)
  const minLag = Math.floor(sampleRate / F0_MAX_HZ)
  const maxLag = Math.ceil(sampleRate / F0_MIN_HZ)

  const f0s: number[] = []
  let nonSilent = 0

  for (let start = 0; start + frame <= pcm.length; start += hop) {
    if (rms(pcm, start, start + frame) < SILENCE_RMS) continue
    nonSilent++

    // 정규화 자기상관 r(lag) / r(0)
    let r0 = 0
    for (let i = 0; i < frame; i++) r0 += pcm[start + i]! * pcm[start + i]!
    if (r0 === 0) continue

    let bestLag = 0
    let bestCorr = 0
    for (let lag = minLag; lag <= maxLag && lag < frame; lag++) {
      let r = 0
      for (let i = 0; i + lag < frame; i++) r += pcm[start + i]! * pcm[start + i + lag]!
      const corr = r / r0
      if (corr > bestCorr) {
        bestCorr = corr
        bestLag = lag
      }
    }

    if (bestCorr >= VOICED_MIN_CORR && bestLag > 0) f0s.push(sampleRate / bestLag)
  }

  if (nonSilent === 0 || f0s.length < nonSilent * VOICED_MIN_RATIO) return 'unknown'

  const mean = f0s.reduce((a, b) => a + b, 0) / f0s.length
  const variance = f0s.reduce((a, b) => a + (b - mean) ** 2, 0) / f0s.length
  const cv = Math.sqrt(variance) / mean

  return cv <= STABLE_MAX_CV ? 'stable' : 'varied'
}

/** Float32 PCM 한 클립의 음향 특성 */
export function measurePcm(pcm: Float32Array, sampleRate: number, index: number): SpeechFeature {
  const amplitudeRms = rms(pcm)

  let peak = 0
  for (let i = 0; i < pcm.length; i++) {
    const a = Math.abs(pcm[i]!)
    if (a > peak) peak = a
  }

  // 무음 비율 — 20ms 프레임 중 RMS가 임계값 미만인 비율
  const hop = Math.round((sampleRate * HOP_MS) / 1000)
  let frames = 0
  let silent = 0
  for (let start = 0; start + hop <= pcm.length; start += hop) {
    frames++
    const level = rms(pcm, start, start + hop)
    if (level < SILENCE_RMS) silent++
  }
  const silenceRatio = frames > 0 ? silent / frames : 1

  // 무음 검사용 — 낮은 소리를 걸러 낸 크기 · 그 녹음의 바닥으로 정한 기준 (화면 녹음기와 같은 규칙)
  const filtered = highpass(pcm, sampleRate)
  const levels: number[] = []
  for (let start = 0; start + hop <= filtered.length; start += hop) {
    levels.push(20 * Math.log10(Math.max(rms(filtered, start, start + hop), 1e-6)))
  }
  const gate = voiceThresholds(lowPercentile(levels))
  const sounding = levels.filter((db) => db >= gate.startDb).length

  const usable =
    amplitudeRms >= USABLE_MIN_RMS && silenceRatio <= USABLE_MAX_SILENCE && peak < CLIP_PEAK

  return {
    index,
    amplitudeRms: round(amplitudeRms),
    peak: round(peak),
    silenceRatio: round(silenceRatio),
    soundMs: sounding * HOP_MS,
    ...(gate.floorDb !== null ? { floorDb: Math.round(gate.floorDb) } : {}),
    soundStartDb: Math.round(gate.startDb),
    pitchSummary: pitchSummary(pcm, sampleRate),
    usable,
  }
}

// ── 잡음 진단 (2026-12-04 · 키오스크 실기에서 "잡음이 계속 들어간다" — 로그로만 남긴다 · 판정 · 리포트에 쓰지 않는다) ──

const dbOf = (power: number): number => (power > 1e-12 ? 10 * Math.log10(power) : -120)

/** 제자리 복소 FFT (radix-2) — n은 2의 거듭제곱 */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j]!, re[i]!]
      ;[im[i], im[j]] = [im[j]!, im[i]!]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k)
        const wi = Math.sin(ang * k)
        const a = i + k
        const b = a + len / 2
        const tr = re[b]! * wr - im[b]! * wi
        const ti = re[b]! * wi + im[b]! * wr
        re[b] = re[a]! - tr
        im[b] = im[a]! - ti
        re[a] = re[a]! + tr
        im[a] = im[a]! + ti
      }
    }
  }
}

/** 잡음 진단 대역 — 낮은 웅웅(전기 · 바닥 울림) / 사람 소리 아래쪽 / 말소리 / 쉬익(마이크 · 증폭 잡음) */
const NOISE_BANDS: [string, number, number][] = [
  ['~120Hz', 0, 120],
  ['120~1k', 120, 1000],
  ['1k~4k', 1000, 4000],
  ['4k~8k', 4000, 8000],
]

/**
 * 녹음 한 개의 잡음 요약 — 로그 한 줄.
 * 바닥 = 조용한 20ms 조각 하위 10%의 크기 · 목소리 = 상위 10% · 차이 = 둘의 차(클수록 깨끗).
 * 대역 = 가장 조용한 조각 20%를 모아 낸 주파수별 크기 — 어느 쪽 잡음인지(웅웅 · 쉬익) 가늠한다.
 * 모두 dBFS(0이 최대). 아이를 평가하는 값이 아니다.
 */
export function noiseSummary(pcm: Float32Array, sampleRate: number): string {
  if (pcm.length < sampleRate * 0.2) return '너무 짧아 재지 않음'
  const hop = Math.round((sampleRate * HOP_MS) / 1000)
  const levels: number[] = []
  for (let s = 0; s + hop <= pcm.length; s += hop) levels.push(20 * Math.log10(Math.max(rms(pcm, s, s + hop), 1e-6)))
  const sorted = [...levels].sort((a, b) => a - b)
  const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!
  const floor = at(0.1)
  const voice = at(0.9)

  let peak = 0
  let clipped = 0
  let sum = 0
  for (let i = 0; i < pcm.length; i++) {
    const a = Math.abs(pcm[i]!)
    if (a > peak) peak = a
    if (a >= CLIP_PEAK) clipped++
    sum += pcm[i]!
  }

  // 가장 조용한 512점 조각 20%의 평균 주파수 세기 (한 창)
  const N = 512
  const frames: { start: number; level: number }[] = []
  for (let s = 0; s + N <= pcm.length; s += N / 2) frames.push({ start: s, level: rms(pcm, s, s + N) })
  frames.sort((a, b) => a.level - b.level)
  const quiet = frames.slice(0, Math.max(1, Math.floor(frames.length * 0.2)))
  const power = new Float64Array(N / 2)
  const re = new Float64Array(N)
  const im = new Float64Array(N)
  let winSum = 0
  for (let i = 0; i < N; i++) winSum += (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1))) ** 2
  for (const { start } of quiet) {
    for (let i = 0; i < N; i++) {
      re[i] = pcm[start + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)))
      im[i] = 0
    }
    fft(re, im)
    for (let k = 0; k < N / 2; k++) power[k] = power[k]! + (re[k]! ** 2 + im[k]! ** 2) / (winSum * N) / quiet.length
  }
  const bands = NOISE_BANDS.map(([name, lo, hi]) => {
    let p = 0
    for (let k = 0; k < N / 2; k++) {
      const hz = (k * sampleRate) / N
      if (hz >= lo && hz < hi) p += 2 * power[k]!
    }
    return `${name} ${dbOf(p).toFixed(0)}`
  })

  const f = (v: number): string => v.toFixed(0)
  return [
    `바닥 ${f(floor)}dB`,
    `목소리 ${f(voice)}dB`,
    `차이 ${f(voice - floor)}dB`,
    `최고 ${f(20 * Math.log10(Math.max(peak, 1e-6)))}dB`,
    `잘림 ${((clipped / pcm.length) * 100).toFixed(2)}%`,
    `직류 ${(sum / pcm.length).toFixed(4)}`,
    `조용한 구간 대역(dB) ${bands.join(' · ')}`,
  ].join(' · ')
}

/**
 * 무음인가 — 소리가 난 시간을 다 합쳐도 SOUND_MIN_MS 에 못 미치면 true.
 * P-05에서 받아쓰기 전에 본다: 무음이면 받아쓰지 않고 "무음"으로 처리한다 (V2_PLAN §3).
 *
 * `usable`(무음 **비율**)을 그대로 쓰지 않는다 — v2는 아이가 [다 말했어요]를 눌러야 녹음이 끝나서,
 * 짧은 어절을 말하고 버튼을 늦게 누르면 말을 했는데도 무음 비율이 높게 나온다.
 * 클리핑도 무음이 아니다 (말소리는 들어 있다).
 */
export function isSilent(feature: SpeechFeature): boolean {
  return feature.soundMs < SOUND_MIN_MS
}

/** 저장된 16bit 모노 WAV를 읽어 측정한다 (storage.ts가 쓰는 RIFF 규격 그대로) */
export async function measureWavFile(path: string, index: number): Promise<SpeechFeature> {
  const buf = await readFile(path)
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`WAV 아님: ${path}`)
  }
  const sampleRate = buf.readUInt32LE(24)
  const bitsPerSample = buf.readUInt16LE(34)
  if (bitsPerSample !== 16) throw new Error(`16bit WAV만 지원: ${path}`)

  // data 청크 탐색
  let offset = 12
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4)
    const size = buf.readUInt32LE(offset + 4)
    if (id === 'data') {
      const samples = size / 2
      const pcm = new Float32Array(samples)
      for (let i = 0; i < samples; i++) pcm[i] = buf.readInt16LE(offset + 8 + i * 2) / 0x8000
      return measurePcm(pcm, sampleRate, index)
    }
    offset += 8 + size + (size % 2)
  }
  throw new Error(`data 청크 없음: ${path}`)
}

function round(v: number): number {
  return Math.round(v * 100) / 100
}
