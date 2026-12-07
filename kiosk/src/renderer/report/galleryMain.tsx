/**
 * report/galleryMain.tsx — 보호자 리포트 40가지를 버튼으로 바꿔 보는 점검 페이지 (report-gallery.html · 2026-12-07)
 *
 * 2026-12-07 사용자: "발화 문장을 기준으로 잘했어요 · 못했어요 보고서 경우의 수를 다 PDF로 만들지 말고 HTML에서 버튼 누르면 볼 수 있게".
 * 리포트를 새로 그리지 않는다 — 메일로 가는 PDF와 **같은** 문구(shared/report.ts buildReport)와 **같은** 틀(ReportPage · report.css)을 그대로 띄운다.
 * 그래서 문장(jobs.ts SENTENCES — B모드 따라 말할 문장) · 문구 · 디자인을 바꾸면 여기도 그대로 바뀐다.
 *
 * 경우 = 직업 4 × (만 4세: ㄹ 2가지 + 만 5세 · 만 6세 이상: ㄹ × ㅅ·ㅆ 4가지씩) = 40 (shared/report.ts allReportInputs).
 * 쪽이 A4를 넘치면 왼쪽에 빨갛게 알린다 (reportMain.tsx와 같은 잣대).
 * 앱에는 들어가지 않는다. 한 파일로 뽑기: npm run report:gallery → kiosk/report-gallery/ (out/ 아님 — 설치판에 들어간다)
 */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { allReportInputs, buildReport } from '@shared/report'
import { ageGroupLabel } from '@shared/jobs'
import type { AgeGroup, JobId, ReportInput, TargetSound } from '@shared/types'
import '../styles/fonts.css'
import '../styles/report.css'
import '../styles/report-gallery.css'
import { ReportPage } from './ReportPage'

type Result = 'well' | 'different'

/** 체험한 날 — 페이지를 연 날로 적는다 (헤더의 날짜만 바뀐다) */
const CASES = allReportInputs(new Date().toISOString())
const JOB_IDS = [...new Set(CASES.map((c) => c.job))]
const AGES = [...new Set(CASES.map((c) => c.ageGroup))]

/** 리포트에 적히는 직업 이름 ("경찰관" · "콘텐츠크리에이터") — 리포트 문구에서 그대로 가져온다 */
const JOB_NAME = Object.fromEntries(
  JOB_IDS.map((job) => [job, buildReport(CASES.find((c) => c.job === job)!).record.jobLine.split(' — ')[0]]),
) as Record<JobId, string>

/** 소리 이름 ("모음 사이 ㄹ") — 리포트 문구에서 그대로 가져온다 */
const SOUND_NAME = Object.fromEntries(
  buildReport(CASES.find((c) => c.sounds.length > 1)!).record.legend.map((l) => [l.sound, l.name]),
) as Record<TargetSound, string>

const RESULT_TEXT: Record<Result, string> = { well: '잘 인식됨', different: '잘 인식 안 됨' }
const isWell = (r: string): r is 'well' => r === 'well'

/** A4 높이(px) — 크로미움이 쪽 높이를 내림하므로 reportMain.tsx · report.css와 같이 1px 뺀다 */
const PAGE_LIMIT_PX = (297 / 25.4) * 96 - 1
/** 쪽 사이 · 판 둘레 (report-gallery.css와 같다) */
const STAGE_PAD_PX = 32

function caseKey(c: ReportInput): string {
  return `${c.job}-${c.ageGroup.replace('+', 'up')}-${c.sounds.map((s) => (isWell(s.result) ? 'O' : 'X')).join('')}`
}

interface Pick {
  job: JobId
  age: AgeGroup
  /** 만 4세로 갔다 와도 ㅅ·ㅆ 고른 것을 잊지 않게 둘 다 들고 있는다 */
  results: Record<TargetSound, Result>
}

function pickOf(c: ReportInput, keep?: Pick): Pick {
  const results: Record<TargetSound, Result> = { ...(keep?.results ?? { ㄹ: 'well', 'ㅅ·ㅆ': 'well' }) }
  for (const s of c.sounds) results[s.sound] = isWell(s.result) ? 'well' : 'different'
  return { job: c.job, age: c.ageGroup, results }
}

function indexOf(p: Pick): number {
  return CASES.findIndex(
    (c) => c.job === p.job && c.ageGroup === p.age && c.sounds.every((s) => (isWell(s.result) ? 'well' : 'different') === p.results[s.sound]),
  )
}

function fromHash(): Pick {
  const key = decodeURIComponent(location.hash.slice(1))
  return pickOf(CASES.find((c) => caseKey(c) === key) ?? CASES[0])
}

function Choice<T extends string>({
  options,
  value,
  label,
  onPick,
}: {
  options: readonly T[]
  value: T
  label: (v: T) => ReactNode
  onPick: (v: T) => void
}): ReactNode {
  return (
    <div className="gal-choice">
      {options.map((o) => (
        <button key={o} type="button" aria-pressed={o === value} onClick={() => onPick(o)}>
          {label(o)}
        </button>
      ))}
    </div>
  )
}

function Mark({ result }: { result: string }): ReactNode {
  return isWell(result) ? (
    <b className="gal-ok" aria-label="잘 인식됨">
      ○
    </b>
  ) : (
    <b className="gal-no" aria-label="잘 인식 안 됨">
      ✕
    </b>
  )
}

function Gallery(): ReactNode {
  const [pick, setPick] = useState<Pick>(fromHash)
  const [side, setSide] = useState(true)
  const [fit, setFit] = useState(true)

  const index = indexOf(pick)
  const current = CASES[index]
  const content = buildReport(current)

  const go = (i: number): void => setPick((p) => pickOf(CASES[(i + CASES.length) % CASES.length], p))

  // 주소 뒤 # — 고른 경우를 그대로 다시 열 수 있게 (예: #police-5-OX)
  useEffect(() => {
    history.replaceState(null, '', `#${caseKey(current)}`)
  }, [current])

  useEffect(() => {
    const onHash = (): void => setPick(fromHash)
    const onKey = (e: KeyboardEvent): void => {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key === 'ArrowRight') setPick((p) => pickOf(CASES[(indexOf(p) + 1) % CASES.length], p))
      if (e.key === 'ArrowLeft') setPick((p) => pickOf(CASES[(indexOf(p) - 1 + CASES.length) % CASES.length], p))
    }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  // ── 크기 맞추기 · 넘침 재기 ──
  const stageRef = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0, stage: 0 })
  const scale = fit && box.w > 0 ? Math.min(1, (box.stage - STAGE_PAD_PX * 2) / box.w) : 1
  const scaleRef = useRef(scale)
  scaleRef.current = scale
  const [overflow, setOverflow] = useState<string[]>([])

  useLayoutEffect(() => {
    const stage = stageRef.current
    const sheet = sheetRef.current
    if (!stage || !sheet) return
    const measure = (): void => {
      const next = { w: sheet.offsetWidth, h: sheet.offsetHeight, stage: stage.clientWidth }
      setBox((b) => (b.w === next.w && b.h === next.h && b.stage === next.stage ? b : next))
      // 줄인 크기가 아니라 실제 A4 크기로 잰다 — 화면에서 줄인 비율로 되돌린다
      const s = scaleRef.current
      const found = [...sheet.querySelectorAll('.page')].flatMap((page, i) => {
        const over = page.getBoundingClientRect().height / s - PAGE_LIMIT_PX
        return over > 0.1 ? [`${i + 1}쪽이 ${over.toFixed(1)}px 넘쳐요`] : []
      })
      setOverflow((o) => (o.join() === found.join() ? o : found))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(stage)
    ro.observe(sheet)
    void document.fonts.ready.then(measure)
    return () => ro.disconnect()
  }, [index, side, scale])

  const sounds = current.sounds.map((s) => s.sound)

  return (
    <div className="gal">
      <aside className="gal-side">
        <h1>보호자 리포트 — 모든 경우</h1>
        <p className="gal-note">B모드 따라 말할 문장 기준 · 메일로 가는 PDF와 같은 문구 · 같은 모양</p>

        <section>
          <h2>직업</h2>
          <Choice options={JOB_IDS} value={pick.job} label={(j) => JOB_NAME[j]} onPick={(job) => setPick((p) => ({ ...p, job }))} />
        </section>

        <section>
          <h2>나이</h2>
          <Choice options={AGES} value={pick.age} label={ageGroupLabel} onPick={(age) => setPick((p) => ({ ...p, age }))} />
        </section>

        <section>
          <h2>관찰 결과</h2>
          {sounds.map((sound) => (
            <div key={sound} className="gal-sound">
              <span className="gal-sound__name" data-tone={sound === 'ㄹ' ? 'r' : 's'}>
                {SOUND_NAME[sound]}
              </span>
              <Choice
                options={['well', 'different'] as const}
                value={pick.results[sound]}
                label={(r) => RESULT_TEXT[r]}
                onPick={(r) => setPick((p) => ({ ...p, results: { ...p.results, [sound]: r } }))}
              />
            </div>
          ))}
          {sounds.length === 1 && <p className="gal-note">만 4세는 모음 사이 ㄹ만 살펴봐요</p>}
        </section>

        <section className="gal-nav">
          <button type="button" onClick={() => go(index - 1)} aria-label="이전 경우">
            ◀
          </button>
          <span>
            <b>{index + 1}</b> / {CASES.length}
          </span>
          <button type="button" onClick={() => go(index + 1)} aria-label="다음 경우">
            ▶
          </button>
        </section>
        <p className={overflow.length > 0 ? 'gal-check gal-check--bad' : 'gal-check'}>
          {overflow.length > 0 ? `⚠ ${overflow.join(' · ')}` : `A4 2쪽 · 넘침 없음${content.reason ? '' : ' · 2쪽 넓게(모두 잘 인식됨)'}`}
        </p>

        <section>
          <h2>보기</h2>
          <div className="gal-view">
            <Choice options={['side', 'stack'] as const} value={side ? 'side' : 'stack'} label={(v) => (v === 'side' ? '나란히' : '위아래')} onPick={(v) => setSide(v === 'side')} />
            <Choice options={['fit', 'real'] as const} value={fit ? 'fit' : 'real'} label={(v) => (v === 'fit' ? '화면에 맞춤' : '실제 크기')} onPick={(v) => setFit(v === 'fit')} />
          </div>
        </section>

        <section>
          <h2>40가지 한눈에</h2>
          <div className="gal-all">
            {JOB_IDS.map((job) => (
              <div key={job} className="gal-all__job">
                <h3>{JOB_NAME[job]}</h3>
                <div className="gal-all__cases">
                  {CASES.map((c, i) =>
                    c.job !== job ? null : (
                      <button key={i} type="button" aria-pressed={i === index} title={caseKey(c)} onClick={() => go(i)}>
                        <span className="gal-all__age">{ageGroupLabel(c.ageGroup).replace('만 ', '').replace(' 이상', '+')}</span>
                        {c.sounds.map((s) => (
                          <span key={s.sound} className="gal-all__mark">
                            {s.sound}
                            <Mark result={s.result} />
                          </span>
                        ))}
                      </button>
                    ),
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        <p className="gal-note">← → 키로도 넘겨요 · 인쇄(Ctrl+P)하면 지금 리포트만 A4 2쪽으로 나와요 · 날짜는 오늘로 적혀요</p>
      </aside>

      <div className="gal-stage" ref={stageRef}>
        <div className="gal-frame" style={{ width: box.w * scale || undefined, height: box.h * scale || undefined }}>
          <div
            ref={sheetRef}
            className={side ? 'gal-sheet' : 'gal-sheet gal-sheet--stack'}
            style={{ transform: scale === 1 ? undefined : `scale(${scale})` }}
          >
            <ReportPage content={content} />
          </div>
        </div>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Gallery />)
