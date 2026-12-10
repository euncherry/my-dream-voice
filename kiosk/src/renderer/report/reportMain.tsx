/**
 * report/reportMain.tsx — 보호자 리포트 PDF 페이지의 시작점 (숨긴 창 · main/reportPdf.ts)
 * 주소 뒤 #에 실린 재료(나이 · 직업 · 날짜 · 소리 결과)로 그리고, 글꼴 · 그림이 다 뜨면 window.__MDV_REPORT__로 알린다.
 *
 * #preview=… 이면 P-07 [분석 및 프린트]의 리포트 미리보기다 (2026-12-09 — P-07이 iframe으로 띄운다).
 *   재료는 나이 · 직업 · 날짜뿐이다 — 관찰 결과를 받지 않는다 (CLAUDE.md 금지사항 7).
 *   1쪽의 머리 · ① · ②(메모 없이) + ③ 빈 카드만 그리고(ReportFrontPage), 흐림을 어디서 시작할지(③ 위끝 · ② 소리 칸 아래끝)를 부모 창에 알린다.
 * #closing=<직업> 이면 P-07 A모드의 마무리 장면이다 (2026-12-09 — 2쪽 끝 장면만 · 재료는 직업뿐).
 */

import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { buildReport, buildReportFront, reportClosing } from '@shared/report'
import type { JobId, ReportInput } from '@shared/types'
import '../styles/fonts.css'
import '../styles/report.css'
import { ClosingOnlyPage, ReportFrontPage, ReportPage } from './ReportPage'
import type { ReportPreviewReady } from './ReportPreview'
import type { ReportClosingReady } from './ReportClosing'

declare global {
  interface Window {
    __MDV_REPORT__?: { ok: true; overflow: string[] } | { ok: false; error: string }
  }
}

const PREVIEW = 'preview='
const CLOSING = 'closing='
const JOBS: readonly JobId[] = ['police', 'singer', 'astronaut', 'creator']

const FONTS = ['400 16px Pretendard', '700 16px Pretendard', '400 16px SchoolSafetyRoundedSmile', '700 16px SchoolSafetyRoundedSmile']

async function waitAssets(): Promise<void> {
  const faces = await Promise.all(FONTS.map((f) => document.fonts.load(f, '가')))
  if (faces.some((f) => f.length === 0)) throw new Error('리포트 글꼴을 불러오지 못했다')
  await Promise.all([...document.images].map((img) => img.decode()))
}

async function drawPreview(raw: string): Promise<void> {
  const { ageGroup, job, createdAt } = JSON.parse(decodeURIComponent(raw)) as Pick<ReportInput, 'ageGroup' | 'job' | 'createdAt'>
  document.documentElement.classList.add('report-preview')
  const front = buildReportFront({ ageGroup, job, createdAt })
  flushSync(() => createRoot(document.getElementById('root')!).render(<ReportFrontPage front={front} />))
  await waitAssets()
  const page = document.querySelector('.page')!.getBoundingClientRect()
  const memo = document.querySelector('.sounds .memo')?.getBoundingClientRect()
  const pair = document.querySelector('.sounds .pair')?.getBoundingClientRect()
  const ghost = document.querySelector('.ghost')!.getBoundingClientRect()
  const ready: ReportPreviewReady = {
    type: 'mdv-report-preview',
    veilTop: Math.round((memo ?? ghost).top - page.top),
    tilesBottom: Math.round((pair ?? memo ?? ghost).bottom - page.top),
    height: Math.round(ghost.bottom - page.top),
  }
  // 같은 앱의 페이지(index.html)에만 보낸다
  window.parent.postMessage(ready, location.origin === 'null' ? '*' : location.origin)
}

async function drawClosing(raw: string): Promise<void> {
  const job = decodeURIComponent(raw) as JobId
  if (!JOBS.includes(job)) throw new Error('알 수 없는 직업: ' + job)
  document.documentElement.classList.add('report-preview')
  flushSync(() => createRoot(document.getElementById('root')!).render(<ClosingOnlyPage job={job} closing={reportClosing(job)} />))
  await waitAssets()
  const box = document.querySelector('.closing')!.getBoundingClientRect()
  const ready: ReportClosingReady = {
    type: 'mdv-report-closing',
    left: Math.round(box.left),
    top: Math.round(box.top),
    width: Math.round(box.width),
    height: Math.round(box.height),
  }
  window.parent.postMessage(ready, location.origin === 'null' ? '*' : location.origin)
}

async function draw(): Promise<void> {
  if (location.hash.startsWith('#' + PREVIEW)) return drawPreview(location.hash.slice(1 + PREVIEW.length))
  if (location.hash.startsWith('#' + CLOSING)) return drawClosing(location.hash.slice(1 + CLOSING.length))
  const input = JSON.parse(decodeURIComponent(location.hash.slice(1))) as ReportInput
  const content = buildReport(input)
  flushSync(() => createRoot(document.getElementById('root')!).render(<ReportPage content={content} />))

  await waitAssets()

  // 쪽이 정해 둔 높이(report.css .page min-height)보다 커졌는지 — 커지면 쪽이 하나 더 생긴다 (글자는 잘리지 않는다)
  const overflow = [...document.querySelectorAll('.page')].flatMap((page, i) => {
    const over = page.getBoundingClientRect().height - ((297 / 25.4) * 96 - 1)
    return over > 0.1 ? [`${i + 1}쪽 ${over.toFixed(1)}px`] : []
  })
  window.__MDV_REPORT__ = { ok: true, overflow }
}

draw().catch((e: unknown) => {
  window.__MDV_REPORT__ = { ok: false, error: (e as Error).message || '리포트를 그리지 못했다' }
})
