/**
 * src/main/index.ts — 창 생성 · 앱 수명주기
 *
 * CLAUDE.md 금지사항 2: 무거운 연산(받아쓰기·분석·PDF·인쇄·파일 IO)은 전부 이 프로세스.
 * 렌더러는 IPC로 요청만 한다.
 */

import { app, BrowserWindow, session, shell } from 'electron'
import { dirname, join } from 'node:path'
import { adminLock } from './admin'
import { configStatus, loadKioskConfig as readKioskConfig } from './config'
import { loadRendererPage } from './entry'
import { startLogFile } from './logFile'
import { registerIpcHandlers } from './ipc'
import { writeAllReportSamples } from './reportPdf'
import { startRetentionJobs, stopRetentionJobs } from './retention'
import { getSettings, loadSettings } from './settings'
import { ensureDataRoot } from './storage'
import { warmUpSidecar } from './stt'

/**
 * kiosk.config.json 읽기 — 설치 폴더(exe 옆 · 개발 실행은 kiosk/ 폴더) → 앱 데이터 폴더 순서로 찾는다 (config.ts).
 * 없으면 kiosk1 · 가짜 서버(설치판은 전송 실패로 남김) · 관리자 화면 잠김. 조용히 넘어가지 않도록 D-01 · D-02가 크게 알린다 (EnvInfo.config).
 */
function loadKioskConfig(): void {
  // 포터블 실행 파일은 임시 폴더에 풀려서 돈다 — 원래 exe가 있던 폴더를 본다
  const exeDir = process.env['PORTABLE_EXECUTABLE_DIR'] ?? (app.isPackaged ? dirname(process.execPath) : app.getAppPath())
  readKioskConfig([join(exeDir, 'kiosk.config.json'), join(app.getPath('userData'), 'kiosk.config.json')])
  const s = configStatus()
  console.log(
    s.found
      ? `[config] ${s.path} — kioskId=${s.kioskId} serverUrl=${s.serverUrl ? (s.serverTarget === 'real' ? '있음 · 진짜 서버로 보냄' : '있음 · 개발 실행이라 가짜 서버로 시작 (개발용 띠에서 바꾼다)') : '(없음 · mock)'} 관리자 비밀번호=${s.hasAdminPassword ? '있음' : '없음'}`
      : '[config] kiosk.config.json 없음 — 기본값 사용 (kioskId=kiosk1, mock 모드, 관리자 화면 잠김)',
  )
  for (const problem of s.problems) console.warn(`[config] ⚠ ${problem}`)
}

let mainWindow: BrowserWindow | null = null

/** 환경변수 MDV_KIOSK — "0"/"1"이면 관리자 화면 설정보다 먼저 (확인용) */
export function kioskModeForced(): boolean | undefined {
  const forced = process.env['MDV_KIOSK']
  if (forced === '0') return false
  if (forced === '1') return true
  return undefined
}

/**
 * 키오스크 모드 (2026-12-10 사용자 "이제 키오스크 모드로" · 같은 날 "키오스크 모드도 버튼으로") — 켜면 화면 전체를 덮는 키오스크 창
 * (작업 표시줄 · 창 테두리 없음 · Esc로 빠져나가지 않음). D-02 [키오스크 모드 켜기/끄기]가 settings.json kioskMode에 남긴다 ·
 * 한 번도 안 바꿨으면 설치판 켬 · 개발 실행 끔. MDV_KIOSK=0/1이 있으면 그것이 먼저.
 * 나가는 길은 관리자 화면(D-02)의 [최소화] · [앱 종료] · [키오스크 모드 끄기]다 (admin.ts).
 */
export function kioskModeOn(): boolean {
  return kioskModeForced() ?? getSettings().kioskMode ?? app.isPackaged
}

function createWindow(): void {
  const kiosk = kioskModeOn()
  console.log(`[window] ${kiosk ? '키오스크 모드 — 화면 전체' : '보통 창 (개발 실행)'}`)
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    ...(kiosk ? { kiosk: true } : {}),
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#101216',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // 보안 기본값 유지 — 렌더러는 preload가 노출한 window.api로만 메인에 접근
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())
  // [최소화]는 키오스크를 잠깐 풀고 내린다 (키오스크 창은 내려가지 않는다) — 다시 올리면 키오스크로 돌아간다
  mainWindow.on('restore', () => {
    if (kioskModeOn() && mainWindow && !mainWindow.isKiosk()) mainWindow.setKiosk(true)
  })
  // 숨긴 창(PDF 만들기)이 남아 있으면 앱이 안 꺼진다 — 같이 닫는다. 못 보낸 리포트는 기록에 남아 다시 보낸다
  mainWindow.on('closed', () => {
    mainWindow = null
    for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.destroy()
  })

  // 키오스크는 devtools를 열어두기 어렵다 — 렌더러 로그를 메인 터미널로 끌어온다
  mainWindow.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`)
  })
  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.error(`[renderer] 로드 실패 ${code} ${desc} — ${url}`)
  })
  // 화면을 다시 읽거나(Ctrl+R) 렌더러가 죽으면 화면은 P-00부터 다시 뜨는데, 관리자 잠금은 렌더러가 걸 틈이 없다 —
  // 열린 채로 남으면 손님이 관리자 화면에 비밀번호 없이 들어간다. 여기서 잠근다 (2026-12-04)
  mainWindow.webContents.on('did-start-loading', () => adminLock())
  mainWindow.webContents.on('render-process-gone', () => adminLock())

  // 외부 링크는 앱 안에서 열지 않는다 (키오스크 이탈 방지)
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  void loadRendererPage(mainWindow, 'index.html')
}

/**
 * 카메라·마이크 권한.
 * Electron은 기본적으로 media 권한 요청을 거부하므로 명시적으로 허용해야
 * 렌더러의 getUserMedia가 동작한다 (스파이크 ①).
 */
function allowMediaPermissions(): void {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'media')
  })
  ses.setPermissionCheckHandler((_wc, permission) => permission === 'media')
}

/**
 * 카메라 라이브뷰(사이드카의 loopback MJPEG)를 렌더러가 캔버스로 읽을 수 있게 한다.
 *
 * P-06은 촬영 장면을 녹화한다 (라이브뷰 <img> → 캔버스 → MediaRecorder). 라이브뷰는
 * http://127.0.0.1:<포트>/live/<토큰> 이라 앱 화면과 출처가 달라, 그대로 그리면 캔버스가
 * 잠겨 녹화할 수 없다. 사이드카를 고치지 않고, 이 주소의 응답에만 허용 헤더를 붙인다.
 */
function allowLiveViewCapture(): void {
  session.defaultSession.webRequest.onHeadersReceived(
    { urls: ['http://127.0.0.1/*'] },
    (details, callback) => {
      let isLiveView = false
      try {
        isLiveView = new URL(details.url).pathname.startsWith('/live/')
      } catch {
        /* 주소를 읽지 못하면 건드리지 않는다 */
      }
      if (!isLiveView) {
        callback({})
        return
      }
      callback({
        responseHeaders: { ...details.responseHeaders, 'Access-Control-Allow-Origin': ['*'] },
      })
    },
  )
}

// 키오스크 앱은 하나만 뜬다 — 두 번째 실행은 바로 끝내고 먼저 뜬 창을 앞으로 가져온다.
// (시작할 때 남은 세션 폴더를 치우므로, 둘이 뜨면 먼저 뜬 쪽의 진행 중인 세션이 지워진다)
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  // 가장 먼저 — 설치판은 터미널이 없어, 로그를 <userData>/logs/app-날짜.log 에도 남긴다 (logFile.ts)
  startLogFile()

  void app.whenReady().then(async () => {
    app.setAppUserModelId('kr.mdv.kiosk')

    loadKioskConfig() // 가장 먼저 — kioskId · serverUrl · 관리자 비밀번호
    const settings = await loadSettings() // 관리자 화면에서 바꾼 값 — 보관 일수 · 저장 폴더
    allowMediaPermissions()
    allowLiveViewCapture()
    await ensureDataRoot(settings.dataDir)
    registerIpcHandlers()

    createWindow()

    // 보관 일수가 지난 회차 · 끝까지 못 간 회차를 지우고, 못 보낸 리포트를 다시 보낸다 — 그 뒤 지우기는 1시간 · 다시 보내기는 하루 간격 (retention.ts)
    startRetentionJobs()
    // 받아쓰기 사이드카를 미리 띄워 둔다 — 첫 손님의 첫 문장이 사이드카 켜지는 시간에 걸리지 않게 (stt.ts)
    warmUpSidecar()

    // 점검용 — 리포트 PDF 40가지를 그 폴더에 만든다 (reportPdf.ts)
    const samples = process.env['MDV_REPORT_SAMPLES']
    if (samples) void writeAllReportSamples(samples).catch((e: unknown) => console.error('[report] 점검용 PDF 실패', e))

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  stopRetentionJobs()
  if (process.platform !== 'darwin') app.quit()
})

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}
