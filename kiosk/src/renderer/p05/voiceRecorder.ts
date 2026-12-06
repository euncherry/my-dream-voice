/**
 * p05/voiceRecorder.ts — P-05 저절로 녹음 (버튼 없음 · 띵 신호 뒤 바로 녹음 · 조용해지면 저절로 끝)
 *
 * 근거: docs/P05_SCENARIO.md §0 「말하는 신호」 · 「녹음 끝」 · 「연습 반응」
 *
 * 마이크는 P-05에 처음 아이 차례가 올 때 한 번 열고, 화면을 떠날 때 닫는다.
 *   매번 새로 열면 여는 동안(0.2 ~ 0.5초) 아이의 첫소리가 빠진다 (V2_BUILD_CHECKLIST 결정 ④와 같은 문제).
 *   열어 둔 동안에도 **소리를 모으는 것은 record() 동안뿐**이다 — 그 밖의 소리는 어디에도 남지 않는다.
 *
 * 녹음하는 동안 짧은 구간(약 40ms)마다 소리 크기(dBFS)를 잰다:
 *   - 잴 때는 낮은 소리(150Hz 아래 — 전기 웅웅 · 울림)를 걸러 낸다 (2026-12-07). 모으는 PCM(저장 WAV)은 원래 소리 그대로
 *   - 말소리 기준은 그 자리 바닥 잡음을 따라 움직인다 — 마이크가 열린 동안 최근 10초 소리 크기의 아래 10%가 바닥
 *     (shared/voiceLevel.ts voiceThresholds — 바닥 + 10dB · -45 ~ -33dB 사이). 소리를 모으지는 않고 크기만 잰다
 *   - 말소리(기준보다 큼)가 VOICE_MIN_MS 넘게 이어지면 "말을 시작했다"
 *   - 말을 시작한 뒤 SILENCE_END_MS 조용하면 끝 · 말이 없으면 maxMs에 끝
 *   - 말하는 중에는 maxMs에 끊지 않는다 — speakingMaxMs까지 기다린다 (2026-12-06 · 전에는 말하는 중에도 maxMs에 끊었다)
 *   - 가장 큰 소리(peakDb)는 연습의 "크게 / 작게" 반응에 쓴다 (받아쓰기 안 씀)
 *
 * ⚠️ CLAUDE.md 금지사항
 *   2 — 렌더러는 PCM을 모으기만 한다. 리샘플 · WAV 저장 · 받아쓰기는 메인(window.api)
 *   5 — DSP 3종 전부 false
 *   6 — 녹음 중 소리 금지는 부르는 쪽(P05Speak)이 muteClips로 지킨다
 */

import { DSP_OFF } from '../audio/useAudioCapture'
import { LEVEL_HPF_HZ, LEVEL_HPF_STAGES, SILENCE_END_MS, VOICE_FLOOR_WINDOW_MS, VOICE_MIN_MS } from '@shared/constants'
import { HPF_Q_WEBAUDIO_DB, lowPercentile, voiceThresholds, type VoiceThresholds } from '@shared/voiceLevel'

const WORKLET_URL = './worklets/pcm-capture.js'

/** 소리 크기를 재는 간격 */
const TICK_MS = 20

/** 녹음하는 동안 바닥 · 기준을 다시 계산하는 간격 */
const FLOOR_UPDATE_MS = 250

/** 이보다 작은 소리는 이 값으로 친다 (log 0 방지) */
export const FLOOR_DB = -100

export interface RecordResult {
  pcm: Float32Array
  sampleRate: number
  durationSec: number
  /** 말소리가 있었나 — 없으면 무음 */
  voiced: boolean
  /** 녹음 동안 가장 큰 소리 (dBFS · 낮은 소리를 걸러 낸 크기) */
  peakDb: number
  /** 녹음이 끝날 때의 바닥 · 말소리 기준 · "크게" 기준 — 연습 반응(크게/작게)은 loudDb와 peakDb를 견준다 */
  thresholds: VoiceThresholds
  /** 어떻게 끝났나 — max: 말이 없어 maxMs에 / speakingMax: 말하는 중 speakingMaxMs에 */
  end: 'silence' | 'max' | 'speakingMax' | 'cancel'
  /** 말소리가 처음 난 때 (녹음 시작부터 ms) — 말이 없으면 없음. 키오스크 실기 로그용 (2026-12-06) */
  voiceStartMs?: number
  /** 말을 시작한 뒤 문장 가운데서 가장 길게 쉰 시간 (ms · 끝의 조용함은 빼고) — SILENCE_END_MS를 맞출 때 본다 */
  longestPauseMs: number
}

export interface RecordOptions {
  /** 말이 없을 때 끝나는 시간 */
  maxMs: number
  /** 말을 시작한 뒤 끝나는 시간 (녹음 시작부터) — 없으면 maxMs (2026-12-06) */
  speakingMaxMs?: number
  /** 소리 크기 (dBFS)와 지금 기준 — 게이지 · 파형을 소리에 맞춰 움직일 때 */
  onLevel?: (db: number, thresholds: VoiceThresholds) => void
}

/** 0 ~ 1 진폭 → dBFS */
export function toDb(rms: number): number {
  return rms > 0 ? Math.max(FLOOR_DB, 20 * Math.log10(rms)) : FLOOR_DB
}

export class VoiceRecorder {
  private stream: MediaStream | null = null
  private ctx: AudioContext | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private analyser: AnalyserNode | null = null
  private filters: BiquadFilterNode[] = []
  private cancelCurrent: (() => void) | null = null
  /** 최근 소리 크기 (dBFS · TICK_MS마다) — 바닥 잡음을 잰다. 소리 자체는 남기지 않는다 */
  private levels: number[] = []
  private sampler = 0
  /** close()마다 1씩 오른다 — 여는 도중에 닫혔는지 open()이 안다 (2026-12-07 — 열리는 0.2~0.5초 사이 [뒤로]로 나가면 마이크 · 측정이 끝없이 남았다) */
  private generation = 0

  get isOpen(): boolean {
    return this.ctx !== null
  }

  /** 마이크를 연다 (소리는 아직 모으지 않는다). 실패하면 예외 */
  async open(deviceId?: string): Promise<void> {
    if (this.ctx) return
    const gen = this.generation
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        channelCount: 1,
        // ⚠️ 금지사항 5 — 전부 false
        noiseSuppression: DSP_OFF.noiseSuppression,
        echoCancellation: DSP_OFF.echoCancellation,
        autoGainControl: DSP_OFF.autoGainControl,
      },
    })
    if (gen !== this.generation) {
      stream.getTracks().forEach((t) => t.stop())
      throw new Error('마이크를 여는 도중에 닫았습니다')
    }
    let ctx: AudioContext | null = null
    try {
      ctx = new AudioContext()
      await ctx.audioWorklet.addModule(WORKLET_URL)
      if (gen !== this.generation) throw new Error('마이크를 여는 도중에 닫았습니다')
      const source = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 2048 // 48kHz에서 약 43ms
      // 소리 크기는 낮은 소리를 걸러 낸 뒤 잰다 (2026-12-07) — 저장하는 PCM은 source에서 바로 받아 그대로다
      const audio = ctx
      const filters = Array.from({ length: LEVEL_HPF_STAGES }, () => {
        const f = audio.createBiquadFilter()
        f.type = 'highpass'
        f.frequency.value = LEVEL_HPF_HZ
        f.Q.value = HPF_Q_WEBAUDIO_DB
        return f
      })
      filters.reduce<AudioNode>((prev, f) => prev.connect(f), source).connect(analyser)
      // 키오스크 실기 잡음 진단 — 어느 마이크를 어떤 설정으로 잡았는지 (메인 로그 파일로 간다 · 2026-12-04)
      const track = stream.getAudioTracks()[0]
      const s = track?.getSettings() ?? {}
      console.log(
        `[mic] 열림 — ${track?.label || '(이름 없음)'} · 표본 ${String(s.sampleRate ?? '?')}Hz → 처리 ${ctx.sampleRate}Hz · 채널 ${String(s.channelCount ?? '?')} · 잡음제거 ${String(s.noiseSuppression)} · 에코제거 ${String(s.echoCancellation)} · 자동음량 ${String(s.autoGainControl)}`,
      )
      this.stream = stream
      this.ctx = ctx
      this.source = source
      this.analyser = analyser
      this.filters = filters
      // 마이크가 열린 동안 바닥 잡음을 잰다 (크기만 — 소리는 모으지 않는다)
      this.levels = []
      this.sampler = window.setInterval(() => {
        this.levels.push(this.levelDb())
        if (this.levels.length > VOICE_FLOOR_WINDOW_MS / TICK_MS) this.levels.shift()
      }, TICK_MS)
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop())
      void ctx?.close().catch(() => undefined)
      throw e
    }
  }

  /** 지금 기준 — 최근 소리 크기로 잰 바닥에서 (D-01 목소리 크기 재기도 본다) */
  thresholds(): VoiceThresholds {
    return voiceThresholds(lowPercentile(this.levels))
  }

  /** 지금 소리 크기 (dBFS · 낮은 소리를 걸러 낸 크기) — 녹음하지 않을 때도 잴 수 있다 (D-01 목소리 크기 재기) */
  levelDb(): number {
    const analyser = this.analyser
    if (!analyser) return FLOOR_DB
    const buf = new Float32Array(analyser.fftSize)
    analyser.getFloatTimeDomainData(buf)
    let sum = 0
    for (let i = 0; i < buf.length; i++) sum += buf[i]! * buf[i]!
    return toDb(Math.sqrt(sum / buf.length))
  }

  /**
   * 녹음 한 번 — 조용해지거나 maxMs가 되면 저절로 끝난다.
   * 마이크가 열려 있어야 한다 (open).
   */
  record({ maxMs, speakingMaxMs, onLevel }: RecordOptions): Promise<RecordResult> {
    const ctx = this.ctx
    const source = this.source
    if (!ctx || !source) return Promise.reject(new Error('마이크가 열려 있지 않습니다'))

    return new Promise<RecordResult>((resolve) => {
      // 녹음마다 새 수집 노드 — 지난 녹음의 남은 조각이 섞이지 않게
      const node = new AudioWorkletNode(ctx, 'pcm-capture')
      const chunks: Float32Array[] = []
      node.port.onmessage = (e) => chunks.push(e.data as Float32Array)
      source.connect(node)
      // 노드가 돌려면 목적지까지 이어져야 한다 — ⚠️ 게인 0 (마이크 소리가 스피커로 새지 않게)
      const mute = ctx.createGain()
      mute.gain.value = 0
      node.connect(mute).connect(ctx.destination)

      const startedAt = performance.now()
      let lastTick = startedAt
      let run = 0 // 말소리가 이어진 시간
      let voiced = false
      let lastVoiceAt = startedAt
      let voiceStartAt: number | null = null
      let longestPauseMs = 0
      let peakDb = FLOOR_DB
      let done = false
      let th = this.thresholds()
      let thAt = startedAt

      const finish = (end: RecordResult['end']): void => {
        if (done) return
        done = true
        window.clearInterval(timer)
        this.cancelCurrent = null
        // 마지막 조각이 도착하도록 한 틱 양보한 뒤 끊는다
        window.setTimeout(() => {
          try {
            source.disconnect(node)
          } catch {
            /* 이미 끊김 */
          }
          node.port.onmessage = null
          node.disconnect()
          mute.disconnect()
          const total = chunks.reduce((n, c) => n + c.length, 0)
          const pcm = new Float32Array(total)
          let offset = 0
          for (const c of chunks) {
            pcm.set(c, offset)
            offset += c.length
          }
          resolve({
            pcm,
            sampleRate: ctx.sampleRate,
            durationSec: total / ctx.sampleRate,
            voiced,
            peakDb,
            thresholds: th,
            end,
            ...(voiceStartAt !== null ? { voiceStartMs: Math.round(voiceStartAt - startedAt) } : {}),
            longestPauseMs: Math.round(longestPauseMs),
          })
        }, 60)
      }

      const timer = window.setInterval(() => {
        const now = performance.now()
        const dt = now - lastTick
        lastTick = now
        if (now - thAt >= FLOOR_UPDATE_MS) {
          th = this.thresholds()
          thAt = now
        }
        const db = this.levelDb()
        onLevel?.(db, th)
        if (db > peakDb) peakDb = db

        if (db >= th.startDb) {
          // 말을 시작한 뒤 다시 소리가 났다 — 그 사이 쉰 시간
          if (voiced) longestPauseMs = Math.max(longestPauseMs, now - lastVoiceAt - TICK_MS)
          run += dt
          if (!voiced && run >= VOICE_MIN_MS) {
            voiced = true
            voiceStartAt = now - run
          }
          lastVoiceAt = now
        } else {
          run = 0
        }

        if (voiced && now - lastVoiceAt >= SILENCE_END_MS) finish('silence')
        else if (voiced && now - startedAt >= (speakingMaxMs ?? maxMs)) finish('speakingMax')
        else if (!voiced && now - startedAt >= maxMs) finish('max')
      }, TICK_MS)

      this.cancelCurrent = () => finish('cancel')
    })
  }

  /** 녹음 중이면 멈추고(결과는 'cancel'), 마이크를 닫는다 */
  close(): void {
    this.cancelCurrent?.()
    this.cancelCurrent = null
    this.generation++
    window.clearInterval(this.sampler)
    this.sampler = 0
    this.levels = []
    this.filters.forEach((f) => f.disconnect())
    this.filters = []
    this.analyser?.disconnect()
    this.source?.disconnect()
    this.stream?.getTracks().forEach((t) => t.stop())
    void this.ctx?.close().catch(() => undefined)
    this.stream = null
    this.ctx = null
    this.source = null
    this.analyser = null
  }
}
