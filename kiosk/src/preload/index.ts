/**
 * src/preload/index.ts — contextBridge (window.api)
 *
 * contextIsolation을 켠 채로 렌더러에 노출하는 유일한 표면.
 * 여기에 없는 기능은 렌더러가 할 수 없다 = IPC 계약이 곧 이 파일.
 */

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  IPC,
  type AdminChooseDirResult,
  type AdminKeepAlive,
  type AdminResendSummary,
  type AdminStatus,
  type AdminUnlockResult,
  type AnalysisInput,
  type AnalysisOutput,
  type CameraCaptureRequest,
  type CameraCaptureResult,
  type CameraEvent,
  type CameraLiveView,
  type CameraSelfTestReport,
  type CameraStatus,
  type EnvInfo,
  type KioskApi,
  type MockServerState,
  type ServerTarget,
  type ServerTargetState,
  type OpenSessionRequest,
  type OpenSessionResult,
  type PrintRequest,
  type DailyPrintStatus,
  type PrinterInfo,
  type PrinterPaperInfo,
  type PrintResult,
  type RenderPhotoPdfRequest,
  type ReportInput,
  type SaveResultRequest,
  type SavePhotoRequest,
  type SaveVideoRequest,
  type SaveWavRequest,
  type SavedFile,
  type SendReportRequest,
  type SendReportResult,
  type SessionPaths,
  type SttRequest,
  type SttResult,
} from '../shared/types'

const api: KioskApi = {
  system: {
    envInfo: (): Promise<EnvInfo> => ipcRenderer.invoke(IPC.SYSTEM_ENV_INFO),
    listPrinters: (): Promise<PrinterInfo[]> => ipcRenderer.invoke(IPC.SYSTEM_LIST_PRINTERS),
    printerPaper: (printerName: string): Promise<PrinterPaperInfo> =>
      ipcRenderer.invoke(IPC.SYSTEM_PRINTER_PAPER, printerName),
    setFullscreen: (on: boolean): Promise<void> =>
      ipcRenderer.invoke(IPC.SYSTEM_SET_FULLSCREEN, on),
    revealPath: (path: string): Promise<void> =>
      ipcRenderer.invoke(IPC.SYSTEM_REVEAL_PATH, path),
  },
  session: {
    begin: (prefix?: string): Promise<SessionPaths> =>
      ipcRenderer.invoke(IPC.SESSION_BEGIN, prefix),
    purge: (sessionId: string): Promise<void> => ipcRenderer.invoke(IPC.SESSION_PURGE, sessionId),
    finish: (sessionId: string): Promise<void> => ipcRenderer.invoke(IPC.SESSION_FINISH, sessionId),
  },
  result: {
    save: (req: SaveResultRequest): Promise<void> => ipcRenderer.invoke(IPC.RESULT_SAVE, req),
  },
  admin: {
    unlock: (password: string): Promise<AdminUnlockResult> =>
      ipcRenderer.invoke(IPC.ADMIN_UNLOCK, password),
    lock: (): Promise<void> => ipcRenderer.invoke(IPC.ADMIN_LOCK),
    status: (): Promise<AdminStatus> => ipcRenderer.invoke(IPC.ADMIN_STATUS),
    setRetentionDays: (days: number): Promise<AdminStatus> =>
      ipcRenderer.invoke(IPC.ADMIN_SET_RETENTION, days),
    setPaperLeft: (sheets: number): Promise<AdminStatus> =>
      ipcRenderer.invoke(IPC.ADMIN_SET_PAPER_LEFT, sheets),
    setDailyPrintLimit: (limit: number): Promise<AdminStatus> =>
      ipcRenderer.invoke(IPC.ADMIN_SET_DAILY_PRINT_LIMIT, limit),
    setDevBar: (on: boolean): Promise<AdminStatus> => ipcRenderer.invoke(IPC.ADMIN_SET_DEV_BAR, on),
    setKioskMode: (on: boolean): Promise<AdminStatus> => ipcRenderer.invoke(IPC.ADMIN_SET_KIOSK_MODE, on),
    chooseDataDir: (): Promise<AdminChooseDirResult> => ipcRenderer.invoke(IPC.ADMIN_CHOOSE_DATA_DIR),
    resendNow: (): Promise<AdminResendSummary> => ipcRenderer.invoke(IPC.ADMIN_RESEND_NOW),
    deleteAll: (): Promise<number> => ipcRenderer.invoke(IPC.ADMIN_DELETE_ALL),
    restart: (): Promise<void> => ipcRenderer.invoke(IPC.ADMIN_RESTART),
    minimize: (): Promise<void> => ipcRenderer.invoke(IPC.ADMIN_MINIMIZE),
    quit: (): Promise<void> => ipcRenderer.invoke(IPC.ADMIN_QUIT),
    exportLogs: (): Promise<string> => ipcRenderer.invoke(IPC.ADMIN_EXPORT_LOGS),
    openConfigFolder: (): Promise<string> => ipcRenderer.invoke(IPC.ADMIN_OPEN_CONFIG_FOLDER),
    openDataFolder: (): Promise<string> => ipcRenderer.invoke(IPC.ADMIN_OPEN_DATA_FOLDER),
    keepAlive: (): Promise<AdminKeepAlive> => ipcRenderer.invoke(IPC.ADMIN_KEEP_ALIVE),
  },
  recording: {
    saveWav: (req: SaveWavRequest): Promise<SavedFile> =>
      ipcRenderer.invoke(IPC.RECORDING_SAVE_WAV, req),
    readWav: (path: string): Promise<ArrayBuffer> =>
      ipcRenderer.invoke(IPC.RECORDING_READ_WAV, path),
    deleteWav: (path: string): Promise<void> =>
      ipcRenderer.invoke(IPC.RECORDING_DELETE_WAV, path),
  },
  stt: {
    // src/main/stt.ts — 무음 검사 뒤 파이썬 사이드카(faster-whisper)로 받아쓴다 (2026-12-02 실제)
    transcribe: (req: SttRequest): Promise<SttResult> =>
      ipcRenderer.invoke(IPC.STT_TRANSCRIBE, req),
  },
  photo: {
    save: (req: SavePhotoRequest): Promise<SavedFile> => ipcRenderer.invoke(IPC.PHOTO_SAVE, req),
    read: (path: string): Promise<ArrayBuffer> => ipcRenderer.invoke(IPC.PHOTO_READ, path),
    renderPdf: (req: RenderPhotoPdfRequest): Promise<SavedFile> =>
      ipcRenderer.invoke(IPC.PHOTO_RENDER_PDF, req),
  },
  video: {
    save: (req: SaveVideoRequest): Promise<SavedFile> => ipcRenderer.invoke(IPC.VIDEO_SAVE, req),
    read: (path: string): Promise<ArrayBuffer> => ipcRenderer.invoke(IPC.VIDEO_READ, path),
  },
  camera: {
    status: (): Promise<CameraStatus> => ipcRenderer.invoke(IPC.CAMERA_STATUS),
    connect: (): Promise<CameraStatus> => ipcRenderer.invoke(IPC.CAMERA_CONNECT),
    startLiveView: (): Promise<CameraLiveView> => ipcRenderer.invoke(IPC.CAMERA_LIVE_START),
    stopLiveView: (): Promise<void> => ipcRenderer.invoke(IPC.CAMERA_LIVE_STOP),
    capture: (req: CameraCaptureRequest): Promise<CameraCaptureResult> =>
      ipcRenderer.invoke(IPC.CAMERA_CAPTURE, req),
    simulateDisconnect: (): Promise<void> => ipcRenderer.invoke(IPC.CAMERA_SIMULATE_DISCONNECT),
    selfTest: (): Promise<CameraSelfTestReport> => ipcRenderer.invoke(IPC.CAMERA_SELF_TEST),
    openFolder: (which: 'test' | 'logs'): Promise<void> =>
      ipcRenderer.invoke(IPC.CAMERA_OPEN_FOLDER, which),
    onEvent: (listener: (event: CameraEvent) => void): (() => void) => {
      const handler = (_e: IpcRendererEvent, event: CameraEvent): void => listener(event)
      ipcRenderer.on(IPC.CAMERA_EVENT, handler)
      return () => ipcRenderer.removeListener(IPC.CAMERA_EVENT, handler)
    },
  },
  analysis: {
    // src/main/analysis.ts — 사이드카 음소 판정 · 문장마다
    run: (req: AnalysisInput): Promise<AnalysisOutput> => ipcRenderer.invoke(IPC.ANALYSIS_RUN, req),
  },
  print: {
    silent: (req: PrintRequest): Promise<PrintResult> => ipcRenderer.invoke(IPC.PRINT_SILENT, req),
    daily: (): Promise<DailyPrintStatus> => ipcRenderer.invoke(IPC.PRINT_DAILY),
    devSetToday: (printed: number | null): Promise<DailyPrintStatus> =>
      ipcRenderer.invoke(IPC.PRINT_DEV_SET_TODAY, printed),
  },
  // 진짜 서버 또는 가짜 서버(mock) — 어느 쪽인지는 메인이 정한다 (main/config.ts serverTarget)
  report: {
    openSample: (input: ReportInput): Promise<string> => ipcRenderer.invoke(IPC.REPORT_OPEN_SAMPLE, input),
  },
  server: {
    openSession: (req: OpenSessionRequest): Promise<OpenSessionResult> =>
      ipcRenderer.invoke(IPC.SERVER_OPEN_SESSION, req),
    sendReport: (req: SendReportRequest): Promise<SendReportResult> =>
      ipcRenderer.invoke(IPC.SERVER_SEND_REPORT, req),
    closeSession: (sessionToken: string): Promise<void> =>
      ipcRenderer.invoke(IPC.SERVER_CLOSE_SESSION, sessionToken),
    mockGet: (): Promise<MockServerState> => ipcRenderer.invoke(IPC.SERVER_MOCK_GET),
    mockSet: (state: Partial<MockServerState>): Promise<MockServerState> =>
      ipcRenderer.invoke(IPC.SERVER_MOCK_SET, state),
    targetGet: (): Promise<ServerTargetState> => ipcRenderer.invoke(IPC.SERVER_TARGET_GET),
    targetSet: (target: ServerTarget): Promise<ServerTargetState> =>
      ipcRenderer.invoke(IPC.SERVER_TARGET_SET, target),
  },
}

contextBridge.exposeInMainWorld('api', api)
