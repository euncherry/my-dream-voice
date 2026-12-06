/**
 * components/VoiceLevelPanel.tsx — D-01 [하드웨어 체크] 목소리 크기 재기 (개발 · 설치 점검용)
 *
 * 근거: docs/P05_SCENARIO.md §0 「연습 반응」 — "준비 완료!" 연습은 **목소리 크기로만** 반응한다 (크게 / 작게 / 무음).
 * 그 기준은 주변 소음에 따라 달라서 2026-12-07부터 **바닥 잡음을 따라 움직인다** (shared/voiceLevel.ts — 바닥 + 10dB ·
 * -45 ~ -33dB 사이 · "크게"는 그보다 10dB 위). 이 칸에서 그 자리의 바닥 · 기준이 어떻게 잡히는지, 아이 목소리가 넘는지 본다.
 *
 * 보는 것
 *   - 지금 소리 크기 (dBFS — 마이크가 받을 수 있는 가장 큰 소리 = 0, 작을수록 음수. 소음계의 dB와는 다른 숫자다)
 *   - 바닥 잡음 · 지금 기준 (P-05 녹음기와 같은 계산 — 최근 10초의 아래 10% · 낮은 소리를 걸러 낸 크기)
 *   - [말해 보기] — P-05 연습과 **똑같이** 녹음해서(조용해지면 끝 · 최대 4초) 가장 큰 소리와 판단(크게 / 작게 / 무음)을 보여 준다
 *
 * P-05와 같이 **기본 마이크**를 쓴다 (V2_BUILD_CHECKLIST 결정 ④ — 마이크 고정은 아직). 녹음은 저장하지 않는다.
 * ⚠️ 숫자는 이 개발 화면에서만 보인다 — 아이 화면(P-05)에는 내보내지 않는다 (CLAUDE.md 금지사항 7).
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { RECORD_MAX_WORD_MS } from '@shared/constants'
import { voiceThresholds, type VoiceThresholds } from '@shared/voiceLevel'
import { FLOOR_DB, VoiceRecorder } from '../p05/voiceRecorder'

/** 막대가 보여 주는 범위 */
const BAR_MIN_DB = -80

interface Trial {
  at: string
  voiced: boolean
  peakDb: number
  loudDb: number
  sec: number
  end: string
}

function judge(t: Trial): string {
  if (!t.voiced) return '무음 → "아직 못 들었나 봐" · 한 번 더'
  return t.peakDb >= t.loudDb ? '크게 → 칭찬' : '작게 → "너~무 멀리 있나 봐"'
}

function pct(db: number): number {
  return Math.max(0, Math.min(100, ((db - BAR_MIN_DB) / -BAR_MIN_DB) * 100))
}

export function VoiceLevelPanel({ disabled }: { disabled?: boolean }): ReactNode {
  const recRef = useRef<VoiceRecorder | null>(null)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(FLOOR_DB)
  const [th, setTh] = useState<VoiceThresholds>(() => voiceThresholds(null))
  const [trying, setTrying] = useState(false)
  const [opening, setOpening] = useState(false)
  const [trials, setTrials] = useState<Trial[]>([])

  useEffect(() => () => recRef.current?.close(), [])

  // 마이크가 열려 있는 동안 소리 크기를 잰다 (10번/초)
  useEffect(() => {
    if (!open) return
    const id = window.setInterval(() => {
      const rec = recRef.current
      setNow(rec?.levelDb() ?? FLOOR_DB)
      if (rec) setTh(rec.thresholds())
    }, 100)
    return () => window.clearInterval(id)
  }, [open])

  async function toggle(): Promise<void> {
    setError(null)
    if (open) {
      recRef.current?.close()
      recRef.current = null
      setTh(voiceThresholds(null))
      setOpen(false)
      setNow(FLOOR_DB)
      return
    }
    // 여는 동안에도 recRef에 둔다 — 그 사이 화면을 떠나면 정리(close)가 닿게 (2026-12-07)
    const rec = new VoiceRecorder()
    recRef.current = rec
    setOpening(true)
    try {
      await rec.open()
      setOpen(true)
    } catch (e) {
      if (recRef.current === rec) recRef.current = null
      setError((e as Error).message)
    } finally {
      setOpening(false)
    }
  }

  async function tryVoice(): Promise<void> {
    const rec = recRef.current
    if (!rec || trying) return
    setTrying(true)
    try {
      const started = performance.now()
      const r = await rec.record({ maxMs: RECORD_MAX_WORD_MS })
      // 녹음은 저장하지 않는다 — 크기만 본다
      setTrials((list) =>
        [
          {
            at: new Date().toLocaleTimeString('ko-KR'),
            voiced: r.voiced,
            peakDb: r.peakDb,
            loudDb: r.thresholds.loudDb,
            sec: (performance.now() - started) / 1000,
            end: r.end === 'silence' ? '조용해져서' : r.end === 'max' || r.end === 'speakingMax' ? '최대 시간' : '멈춤',
          },
          ...list,
        ].slice(0, 10),
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setTrying(false)
    }
  }

  return (
    <section className="panel">
      <div className="panel__head">
        <strong>목소리 크기 재기 — P-05 "준비 완료!" 연습 기준 맞추기</strong>
      </div>

      <div className="row" style={{ justifyContent: 'flex-start' }}>
        <button className={`btn ${open ? 'btn--danger' : 'btn--primary'}`} onClick={() => void toggle()} disabled={disabled || trying || opening}>
          {open ? '■ 마이크 닫기' : '● 마이크 열기 (기본 마이크)'}
        </button>
        <button className="btn" onClick={() => void tryVoice()} disabled={!open || trying}>
          {trying ? '말해 보세요… (조용해지면 끝)' : '🎤 말해 보기 (P-05와 똑같이)'}
        </button>
      </div>

      {error && <p className="err">{error}</p>}

      <div className="meter" style={{ position: 'relative' }}>
        <div className="meter__fill" style={{ width: `${pct(now)}%` }} />
        {/* 기준선 — 말소리 시작 · 크게 */}
        <i style={{ position: 'absolute', top: 0, bottom: 0, left: `${pct(th.startDb)}%`, width: 2, background: '#f5c542' }} />
        <i style={{ position: 'absolute', top: 0, bottom: 0, left: `${pct(th.loudDb)}%`, width: 2, background: '#ff6a4e' }} />
      </div>

      <dl className="kv">
        <dt>지금 소리</dt>
        <dd className="mono">{open ? `${now.toFixed(1)} dBFS` : '—'}</dd>
        <dt>바닥 잡음 (최근 10초의 아래 10%)</dt>
        <dd className="mono">{open ? (th.floorDb === null ? '재는 중' : `${th.floorDb.toFixed(1)} dBFS`) : '—'}</dd>
        <dt>지금 기준 (바닥을 따라 움직임)</dt>
        <dd className="mono">
          말소리 {th.startDb.toFixed(1)} dBFS (노란 선) · 크게 {th.loudDb.toFixed(1)} dBFS (빨간 선)
        </dd>
      </dl>

      <table className="tbl">
        <thead>
          <tr>
            <th>시각</th>
            <th>말소리</th>
            <th>가장 큰 소리</th>
            <th>길이</th>
            <th>끝난 까닭</th>
            <th>P-05 연습이라면</th>
          </tr>
        </thead>
        <tbody>
          {trials.map((t, i) => (
            <tr key={`${t.at}-${i}`}>
              <td className="mono">{t.at}</td>
              <td>{t.voiced ? '있음' : '없음'}</td>
              <td className="mono">
                {t.peakDb.toFixed(1)} dBFS (크게 {t.loudDb.toFixed(0)})
              </td>
              <td className="mono">{t.sec.toFixed(1)}s</td>
              <td>{t.end}</td>
              <td>{judge(t)}</td>
            </tr>
          ))}
          {trials.length === 0 && (
            <tr>
              <td colSpan={6}>아직 없음 — [마이크 열기] 뒤 [말해 보기]</td>
            </tr>
          )}
        </tbody>
      </table>

      <p className="hint">
        보는 법: ① 아무도 말하지 않을 때 <b>지금 소리</b>가 노란 선 아래에 있어야 한다 (기준은 바닥 + 10dB · -45 ~ -33dB 사이에서 움직인다).
        ② 아이가 서는 자리에서 보통 목소리 · 작은 목소리로 "준비 완료!"를 여러 번 말해 본다 — 보통 목소리는 빨간 선을 넘고
        작은 목소리도 노란 선은 넘어야 한다. 여백 숫자는 <code>shared/constants.ts</code>(VOICE_*)에서 고친다. 녹음은 저장하지 않는다.
        소리 크기는 낮은 소리(150Hz 아래)를 걸러 내고 잰다.
      </p>
    </section>
  )
}
