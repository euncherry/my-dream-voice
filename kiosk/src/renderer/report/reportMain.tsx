/**
 * report/reportMain.tsx — 보호자 리포트 PDF 페이지의 시작점 (숨긴 창 · main/reportPdf.ts)
 * 주소 뒤 #에 실린 재료(나이 · 직업 · 날짜 · 소리 결과)로 그리고, 글꼴 · 그림이 다 뜨면 window.__MDV_REPORT__로 알린다.
 */

import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { buildReport } from '@shared/report'
import type { ReportInput } from '@shared/types'
import '../styles/fonts.css'
import '../styles/report.css'
import { ReportPage } from './ReportPage'

declare global {
  interface Window {
    __MDV_REPORT__?: { ok: true; overflow: string[] } | { ok: false; error: string }
  }
}

const FONTS = ['400 16px Pretendard', '700 16px Pretendard', '400 16px SchoolSafetyRoundedSmile', '700 16px SchoolSafetyRoundedSmile']

async function draw(): Promise<void> {
  const input = JSON.parse(decodeURIComponent(location.hash.slice(1))) as ReportInput
  const content = buildReport(input)
  flushSync(() => createRoot(document.getElementById('root')!).render(<ReportPage content={content} />))

  const faces = await Promise.all(FONTS.map((f) => document.fonts.load(f, '가')))
  if (faces.some((f) => f.length === 0)) throw new Error('리포트 글꼴을 불러오지 못했다')
  await Promise.all([...document.images].map((img) => img.decode()))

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
