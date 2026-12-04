/**
 * src/main/reportPdf.ts — 보호자 리포트 PDF (SPEC §4-2 · 2026-12-04)
 *
 * 내용은 shared/report.ts, 틀은 renderer/report.html(report/ReportPage.tsx) — 숨긴 창에 띄워 A4로 printToPDF.
 * 파일로 남기지 않는다 — 메모리에서 바로 서버로 보낸다. 다시 보낼 때는 남긴 관찰 결과로 다시 만든다.
 * 만들지 못하면 던진다 — 빈 PDF를 보내지 않고 "못 보냄"으로 남긴다 (server.ts).
 */

import { app, BrowserWindow, shell } from 'electron'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadRendererPage } from './entry'
import { allReportInputs } from '../shared/report'
import type { ReportInput } from '../shared/types'

/** 한 번 만드는 데 걸려도 되는 시간 — 넘으면 창을 없애고 실패로 본다 */
const REPORT_PDF_TIMEOUT_MS = 20_000

/** 페이지가 남기는 값 (renderer/report/reportMain.tsx) */
type PageState = { ok: true; overflow: string[] } | { ok: false; error: string }

async function waitForPage(win: BrowserWindow): Promise<void> {
  for (;;) {
    const state = (await win.webContents.executeJavaScript('window.__MDV_REPORT__ ?? null', true)) as PageState | null
    if (state?.ok === false) throw new Error(state.error)
    if (state) {
      // 글자를 자르지 않고 쪽이 늘어난다 — 보내는 것은 막지 않고 로그로 알린다
      if (state.overflow.length > 0) console.warn(`[report] 내용이 쪽을 넘친다 — ${state.overflow.join(' · ')}`)
      return
    }
    await new Promise((r) => setTimeout(r, 50))
  }
}

export async function renderReportPdf(input: ReportInput): Promise<Buffer> {
  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  })
  let timer: NodeJS.Timeout | undefined
  try {
    const work = (async () => {
      // 필요한 것만 골라 넘긴다 — 요청에 다른 값이 붙어 와도 페이지로 가지 않는다
      const { ageGroup, job, createdAt } = input
      const sounds = input.sounds.map(({ sound, result }) => ({ sound, result }))
      await loadRendererPage(win, 'report.html', encodeURIComponent(JSON.stringify({ ageGroup, job, createdAt, sounds })))
      await waitForPage(win)
      return win.webContents.printToPDF({
        pageSize: 'A4',
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        printBackground: true,
        preferCSSPageSize: true,
      })
    })()
    work.catch(() => undefined) // 시간 초과로 먼저 끝난 뒤의 실패 — 창을 없애면 여기로 온다
    const pdf = await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`리포트 PDF 시간 초과 (${REPORT_PDF_TIMEOUT_MS / 1000}초)`)), REPORT_PDF_TIMEOUT_MS)
      }),
    ])
    if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('리포트 PDF가 비어 있다')
    return pdf
  } finally {
    clearTimeout(timer)
    if (!win.isDestroyed()) win.destroy()
  }
}

// ── 점검용 ───────────────────────────────────────────────────

function sampleName(input: ReportInput): string {
  const results = input.sounds.map((s) => (s.result === 'well' ? 'O' : 'X')).join('')
  return `${input.job}-${input.ageGroup.replace('+', 'up')}-${results}.pdf`
}

async function writeSample(input: ReportInput, dir: string): Promise<string> {
  await mkdir(dir, { recursive: true })
  const path = join(dir, sampleName(input))
  await writeFile(path, await renderReportPdf(input))
  return path
}

/** D-01 — 하나 만들어 연다 (개발 실행에서만) */
export async function openReportSample(input: ReportInput): Promise<string> {
  if (app.isPackaged) throw new Error('리포트 PDF 점검은 개발 실행에서만 됩니다')
  const path = await writeSample(input, join(tmpdir(), 'mdv-report-sample'))
  const failed = await shell.openPath(path)
  if (failed) throw new Error(failed)
  return path
}

/** MDV_REPORT_SAMPLES=폴더 — 40가지를 전부 만든다 (개발 실행 · 설치판 글꼴 확인) */
export async function writeAllReportSamples(dir: string): Promise<void> {
  const startedAt = Date.now()
  const inputs = allReportInputs(new Date().toISOString())
  for (const input of inputs) await writeSample(input, dir)
  console.log(`[report] 점검용 PDF ${inputs.length}개 — ${Date.now() - startedAt}ms`)
}
