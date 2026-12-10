/**
 * src/main/ipc.ts — IPC 핸들러 등록
 *
 * 렌더러는 window.api(preload)로만 여기에 접근한다.
 * 채널 이름과 요청/응답 타입은 src/shared/types.ts가 단일 정의.
 */

import { app, ipcMain, shell } from 'electron'
import {
  cameraCapture,
  cameraConnect,
  cameraSimulateDisconnect,
  cameraStartLiveView,
  cameraStatus,
  cameraStopLiveView,
  shutdownCamera,
} from './camera'
import { openCameraFolder, runCameraSelfTest } from './cameraSelfTest'
import { shutdownSidecar } from './stt'
import {
  adminChooseDataDir,
  assertMayOpenFolders,
  adminDeleteAll,
  adminKeepAlive,
  adminLock,
  adminResendNow,
  adminOpenConfigFolder,
  adminOpenDataFolder,
  adminRestart,
  adminMinimize,
  adminQuit,
  adminSetDailyPrintLimit,
  adminSetDevBar,
  adminSetKioskMode,
  adminSetPaperLeft,
  adminSetRetentionDays,
  adminStatus,
  adminUnlock,
} from './admin'
import { configStatus, kioskId, serverTargetState, setServerTarget } from './config'
import { getMainWindow } from './index'
import { recordSendAttempt, runCleanup, saveResult } from './retention'
import { dailyPrintStatus, getSettings, setDevPrintedToday } from './settings'
import { runAnalysis } from './analysis'
import { mockServerGet, mockServerSet } from './mock/server'
import { transcribe } from './stt'
import { renderPhotoPdf } from './pdf'
import { openReportSample } from './reportPdf'
import { exportLogs } from './logFile'
import { listPrinters, printSilent, readPrinterPaper } from './print'
import { closeSession, openSession, sendReport } from './server'
import {
  beginSession,
  clearActiveSession,
  DEV_PREFIX,
  deleteWav,
  finishSession,
  getDataRoot,
  insideDataRoot,
  purgeSession,
  readPhoto,
  readVideo,
  readWav,
  savePhoto,
  saveVideo,
  saveWav,
} from './storage'
import {
  IPC,
  type AnalysisInput,
  type ReportInput,
  type CameraCaptureRequest,
  type EnvInfo,
  type MockServerState,
  type ServerTarget,
  type OpenSessionRequest,
  type PrintMode,
  type PrintRequest,
  type RenderPhotoPdfRequest,
  type SaveResultRequest,
  type SavePhotoRequest,
  type SaveVideoRequest,
  type SaveWavRequest,
  type SendReportRequest,
  type SttRequest,
} from '../shared/types'

/**
 * P-07 인쇄 기본값 — 카메라와 같은 규칙이다.
 * 설치판은 실제 인쇄, 개발 실행(npm run dev)은 가짜 인쇄(종이를 쓰지 않는다). MDV_PRINT=real|fake 로 덮어쓴다.
 */
function defaultPrintMode(): PrintMode {
  const forced = process.env['MDV_PRINT']
  if (forced === 'real' || forced === 'fake') return forced
  return app.isPackaged ? 'real' : 'fake'
}

function envInfo(): EnvInfo {
  return {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    dataRoot: getDataRoot(),
    packaged: app.isPackaged,
    printMode: defaultPrintMode(),
    retentionDays: getSettings().retentionDays,
    config: configStatus(),
    devBar: getSettings().devBar,
  }
}

/** 새 손님 회차 — 보관 일수 지난 것 · 끝까지 못 간 것을 먼저 치운다 (D-01 점검 세션은 건드리지 않는다) */
async function beginGuestOrDevSession(prefix?: string): Promise<ReturnType<typeof beginSession>> {
  const effective = prefix ?? kioskId()
  if (effective !== DEV_PREFIX) {
    clearActiveSession() // 앞 손님의 회차는 끝났다 — 정리가 그것도 보게
    await runCleanup()
  }
  return beginSession(effective)
}

export function registerIpcHandlers(): void {
  // ── 시스템 / 환경 ──
  ipcMain.handle(IPC.SYSTEM_ENV_INFO, () => envInfo())
  ipcMain.handle(IPC.SYSTEM_LIST_PRINTERS, () => listPrinters())
  ipcMain.handle(IPC.SYSTEM_PRINTER_PAPER, (_e, printerName: string) =>
    readPrinterPaper(printerName),
  )
  ipcMain.handle(IPC.SYSTEM_SET_FULLSCREEN, (_e, on: boolean) => {
    getMainWindow()?.setFullScreen(on)
  })
  ipcMain.handle(IPC.SYSTEM_REVEAL_PATH, (_e, path: string) => {
    assertMayOpenFolders() // 설치판 — 손님 데이터 폴더가 탐색기로 열린다. 관리자 비밀번호 뒤에서만
    shell.showItemInFolder(insideDataRoot(path, 'revealPath'))
  })

  // ── 세션 폴더 ──
  // prefix 없으면 kioskId를 기본값으로 — D-01 'dev' 등 명시적 prefix는 그대로 쓴다
  ipcMain.handle(IPC.SESSION_BEGIN, (_e, prefix?: string) => beginGuestOrDevSession(prefix))
  ipcMain.handle(IPC.SESSION_PURGE, (_e, sessionId: string) => purgeSession(sessionId))
  // M-03 · 새 손님 — B 보관분(목소리 · 네컷 · result.json)은 남기고 사진 · 영상 · PDF만 (2026-12-02)
  ipcMain.handle(IPC.SESSION_FINISH, (_e, sessionId: string) => finishSession(sessionId))
  ipcMain.handle(IPC.RESULT_SAVE, (_e, req: SaveResultRequest) => saveResult(req))

  // ── D-02 [관리자] — 비밀번호 확인은 메인이 한다 (admin.ts) ──
  ipcMain.handle(IPC.ADMIN_UNLOCK, (_e, password: string) => adminUnlock(password))
  ipcMain.handle(IPC.ADMIN_LOCK, () => adminLock())
  ipcMain.handle(IPC.ADMIN_KEEP_ALIVE, () => adminKeepAlive())
  ipcMain.handle(IPC.ADMIN_STATUS, () => adminStatus())
  ipcMain.handle(IPC.ADMIN_SET_RETENTION, (_e, days: number) => adminSetRetentionDays(days))
  ipcMain.handle(IPC.ADMIN_SET_PAPER_LEFT, (_e, sheets: number) => adminSetPaperLeft(sheets))
  ipcMain.handle(IPC.ADMIN_SET_DAILY_PRINT_LIMIT, (_e, limit: number) => adminSetDailyPrintLimit(limit))
  ipcMain.handle(IPC.ADMIN_SET_DEV_BAR, (_e, on: boolean) => adminSetDevBar(on))
  ipcMain.handle(IPC.ADMIN_SET_KIOSK_MODE, (_e, on: boolean) => adminSetKioskMode(on))
  ipcMain.handle(IPC.ADMIN_CHOOSE_DATA_DIR, () => adminChooseDataDir())
  ipcMain.handle(IPC.ADMIN_RESEND_NOW, () => adminResendNow())
  ipcMain.handle(IPC.ADMIN_DELETE_ALL, () => adminDeleteAll())
  ipcMain.handle(IPC.ADMIN_RESTART, () => adminRestart())
  ipcMain.handle(IPC.ADMIN_MINIMIZE, () => adminMinimize())
  ipcMain.handle(IPC.ADMIN_QUIT, () => adminQuit())
  ipcMain.handle(IPC.ADMIN_OPEN_CONFIG_FOLDER, () => adminOpenConfigFolder())
  ipcMain.handle(IPC.ADMIN_OPEN_DATA_FOLDER, () => adminOpenDataFolder())
  ipcMain.handle(IPC.ADMIN_EXPORT_LOGS, () => {
    assertMayOpenFolders() // 설치판은 관리자 화면을 연 뒤에만
    return exportLogs()
  })

  // ── 녹음 (리샘플·WAV 작성은 메인에서 — CLAUDE.md 금지사항 2) ──
  ipcMain.handle(IPC.RECORDING_SAVE_WAV, (_e, req: SaveWavRequest) => saveWav(req))
  ipcMain.handle(IPC.RECORDING_READ_WAV, (_e, path: string) => readWav(path))
  ipcMain.handle(IPC.RECORDING_DELETE_WAV, (_e, path: string) => deleteWav(path))

  // ── 받아쓰기 (src/main/stt.ts — 파이썬 사이드카) ──
  ipcMain.handle(IPC.STT_TRANSCRIBE, (_e, req: SttRequest) => transcribe(req))

  // ── 촬영 · 네컷 ──
  ipcMain.handle(IPC.PHOTO_SAVE, (_e, req: SavePhotoRequest) => savePhoto(req))
  ipcMain.handle(IPC.PHOTO_READ, (_e, path: string) => readPhoto(path))
  ipcMain.handle(IPC.PHOTO_RENDER_PDF, (_e, req: RenderPhotoPdfRequest) => renderPhotoPdf(req))

  // ── 촬영 장면 영상 (기기 안에만) ──
  ipcMain.handle(IPC.VIDEO_SAVE, (_e, req: SaveVideoRequest) => saveVideo(req))
  ipcMain.handle(IPC.VIDEO_READ, (_e, path: string) => readVideo(path))

  // ── 카메라 사이드카 ──
  ipcMain.handle(IPC.CAMERA_STATUS, () => cameraStatus())
  ipcMain.handle(IPC.CAMERA_CONNECT, () => cameraConnect())
  ipcMain.handle(IPC.CAMERA_LIVE_START, () => cameraStartLiveView())
  ipcMain.handle(IPC.CAMERA_LIVE_STOP, () => cameraStopLiveView())
  ipcMain.handle(IPC.CAMERA_CAPTURE, (_e, req: CameraCaptureRequest) => cameraCapture(req))
  ipcMain.handle(IPC.CAMERA_SIMULATE_DISCONNECT, () => cameraSimulateDisconnect())
  ipcMain.handle(IPC.CAMERA_SELF_TEST, () => runCameraSelfTest())
  ipcMain.handle(IPC.CAMERA_OPEN_FOLDER, (_e, which: 'test' | 'logs') => {
    assertMayOpenFolders() // 설치판 — 탐색기가 열리면 보관 폴더로도 갈 수 있다
    return openCameraFolder(which)
  })

  // ── 분석 (src/main/analysis.ts — 사이드카 음소 판정 · 문장마다) ──
  ipcMain.handle(IPC.ANALYSIS_RUN, (_e, req: AnalysisInput) => runAnalysis(req))

  // ── 인쇄 ──
  ipcMain.handle(IPC.PRINT_SILENT, (_e, req: PrintRequest) => {
    // 인쇄하는 것은 세션 폴더 안에서 만든 PDF뿐이다 (네컷 · D-01 점검표)
    const pdfPath = insideDataRoot(req.pdfPath, 'print')
    if (!pdfPath.toLowerCase().endsWith('.pdf')) throw new Error('print: PDF만 인쇄할 수 있습니다')
    return printSilent({ ...req, pdfPath })
  })
  // 하루 인쇄 한도 (2026-12-08) — 손님 화면(P-01 · P-07)이 읽는다. 숫자만이라 잠금 없음
  ipcMain.handle(IPC.PRINT_DAILY, () => dailyPrintStatus())
  // 개발 실행만 (2026-12-09) — 개발용 띠가 오늘 인쇄 장수를 가짜로 넣는다. 설치판에서는 거절
  ipcMain.handle(IPC.PRINT_DEV_SET_TODAY, (_e, printed: number | null) => {
    if (app.isPackaged) throw new Error('print: 설치판에서는 장수를 바꿀 수 없습니다')
    return setDevPrintedToday(printed === null ? null : Number(printed))
  })

  // ── 백엔드 서버 (src/main/server.ts — 진짜 서버 또는 가짜 서버 · config.ts serverTarget) ──
  ipcMain.handle(IPC.SERVER_OPEN_SESSION, (_e, req: OpenSessionRequest) => openSession(req))
  ipcMain.handle(IPC.SERVER_SEND_REPORT, async (_e, req: SendReportRequest) => {
    const result = await sendReport(req)
    // 보관 회차면 전송 결과를 result.json에 적는다 — 실패분은 retention.ts가 하루 간격으로 다시 보낸다
    await recordSendAttempt(req.sessionId, result)
    return result
  })
  ipcMain.handle(IPC.REPORT_OPEN_SAMPLE, (_e, input: ReportInput) => openReportSample(input))
  ipcMain.handle(IPC.SERVER_CLOSE_SESSION, (_e, sessionToken: string) => closeSession(sessionToken))
  ipcMain.handle(IPC.SERVER_MOCK_GET, () => mockServerGet())
  ipcMain.handle(IPC.SERVER_MOCK_SET, (_e, state: Partial<MockServerState>) =>
    mockServerSet(state),
  )
  // 개발용 띠의 서버 스위치 — 설치판에서는 setServerTarget이 던진다
  ipcMain.handle(IPC.SERVER_TARGET_GET, () => serverTargetState())
  ipcMain.handle(IPC.SERVER_TARGET_SET, (_e, target: ServerTarget) => setServerTarget(target))
}

export function unregisterIpcHandlers(): void {
  Object.values(IPC).forEach((channel) => ipcMain.removeHandler(channel))
}

app.on('will-quit', () => {
  shutdownCamera()
  shutdownSidecar()
  unregisterIpcHandlers()
})
