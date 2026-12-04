/**
 * src/main/entry.ts — 렌더러 페이지 위치 (dev = Vite devServer / prod = out/renderer)
 * index.html = 키오스크 화면 · report.html = 보호자 리포트 PDF (reportPdf.ts가 숨긴 창에 띄운다)
 */

import { app, type BrowserWindow } from 'electron'
import { join } from 'node:path'

export function loadRendererPage(
  win: BrowserWindow,
  page: 'index.html' | 'report.html',
  hash?: string,
): Promise<void> {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) return win.loadURL(`${devUrl}/${page}${hash ? `#${hash}` : ''}`)
  return win.loadFile(join(__dirname, `../renderer/${page}`), hash ? { hash } : undefined)
}
