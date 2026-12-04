/**
 * components/ReportPdfPanel.tsx — D-01 [하드웨어 체크] 보호자 리포트 PDF 확인 (개발 실행에서만)
 * 나이 · 직업 · 소리 결과를 골라 실제와 같은 길(main/reportPdf.ts)로 PDF를 만들어 연다. 서버로 보내지 않는다.
 */

import { useState, type ReactNode } from 'react'
import { JOBS, targetSoundsFor } from '@shared/jobs'
import type { AgeGroup, JobId } from '@shared/types'

const AGES: AgeGroup[] = ['4', '5', '6+']

export function ReportPdfPanel(): ReactNode {
  const [job, setJob] = useState<JobId>('police')
  const [age, setAge] = useState<AgeGroup>('5')
  /** 잘 인식되지 않은 소리 */
  const [missed, setMissed] = useState<string[]>([])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const sounds = targetSoundsFor(age)

  async function open(): Promise<void> {
    setBusy(true)
    try {
      const path = await window.api.report.openSample({
        ageGroup: age,
        job,
        createdAt: new Date().toISOString(),
        sounds: sounds.map((sound) => ({ sound, result: missed.includes(sound) ? 'different' : 'well' })),
      })
      setStatus(`만들어 열었습니다 — ${path}`)
    } catch (e) {
      setStatus(`실패 — ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel">
      <div className="panel__head">
        <strong>보호자 리포트 PDF 확인 (개발 실행 · 서버로 보내지 않음)</strong>
      </div>
      <div className="row" style={{ justifyContent: 'flex-start' }}>
        <select className="sel" value={job} onChange={(e) => setJob(e.target.value as JobId)}>
          {JOBS.map((j) => (
            <option key={j.id} value={j.id}>
              {j.label}
            </option>
          ))}
        </select>
        <select className="sel" value={age} onChange={(e) => setAge(e.target.value as AgeGroup)}>
          {AGES.map((a) => (
            <option key={a} value={a}>
              만 {a}세
            </option>
          ))}
        </select>
        {sounds.map((sound) => (
          <label key={sound}>
            <input
              type="checkbox"
              checked={missed.includes(sound)}
              onChange={(e) => setMissed((m) => (e.target.checked ? [...m, sound] : m.filter((x) => x !== sound)))}
            />
            {sound} 인식 안 됨
          </label>
        ))}
        <button className="btn btn--sm btn--primary" disabled={busy} onClick={() => void open()}>
          {busy ? '만드는 중…' : 'PDF 만들기'}
        </button>
      </div>
      {status && <p>{status}</p>}
    </section>
  )
}
