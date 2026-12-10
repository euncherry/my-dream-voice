/**
 * src/shared/types.ts — IPC 계약 · 데이터 인터페이스 (v2)
 *
 * 메인 · preload · 렌더러가 함께 쓰는 단일 정의.
 * 기준: PAGE_SPEC.md §5(세션 데이터 모델) · SPEC.md §6-2(서버로 보내는 데이터) · V2_PLAN.md §1
 *
 * 받아쓰기 · 음소 판정은 파이썬 사이드카(faster-whisper)가 한다 — 정밀 분석(스펙트로그램 · 피치)은 아직 없다 (SPEC T-4).
 * 여기의 SttRequest/SttResult · AnalysisInput/AnalysisOutput을 그대로 채운다.
 */

// ────────────────────────────────────────────────────────────
// 1. 직업 (SPEC §5 — 4종 · 아이는 1개만 고른다 · 2026-12-02 의사 · 로봇개발자 빠짐)
// ────────────────────────────────────────────────────────────

export type JobId =
  | 'police' // 경찰
  | 'astronaut' // 우주비행사
  | 'singer' // 아이돌 (2026-11-30 "가수"에서 이름만 바뀜 — id · 파일 이름은 singer 그대로)
  | 'creator' // 크리에이터

export type JobCategory = 'traditional' | 'future'

export interface JobDef {
  id: JobId
  /** 화면 · 리포트 표기명 */
  label: string
  category: JobCategory
  /** 프레임 아트 전 — 카드 · 프레임 placeholder 색 */
  placeholderColor: string
}

// ────────────────────────────────────────────────────────────
// 2. 연령 (SPEC §3-2 — 판정 기준이 아니라 문장 난이도 · 안내 톤을 정하는 필터)
// ────────────────────────────────────────────────────────────

/** 만 4세 · 만 5세 · 만 6세 이상 */
export type AgeGroup = '4' | '5' | '6+'

/**
 * 관찰 목표음 — 우리말에서 늦게 습득되는 소리 (SPEC §3-2)
 * 2026-12-02 확정 문장 표대로 두 가지: 모음 사이 ㄹ · 모음 앞 ㅅ·ㅆ (이름은 ㅅ·ㅆ 한 덩어리 — 세기는 2026-12-03부터 ㅅ만 · ㅆ은 "발사"만)
 */
export type TargetSound = 'ㄹ' | 'ㅅ·ㅆ'

// ────────────────────────────────────────────────────────────
// 3. 시나리오 (P-05 — 직업 × 연령 → 장면 + 타깃 문장 2개)
// ────────────────────────────────────────────────────────────

export type ContentSource =
  /** SPEC.md에 적힌 예시 문장 (자문 전 — T-3) */
  | 'spec'
  /** ✅ 확정 문장 (2026-12-01 확정 목록 — 경찰관 · 우주비행사 · 아이돌 · 크리에이터 · 예전 'expert' = 우주비행사 자문 자료도 여기로) */
  | 'confirmed'
  /** 흐름도 구성 스케치에 적힌 예시 (임시) */
  | 'sketch'
  /** 시나리오 초안의 후보 문장 (docs/P05_SCENARIO.md — 전문가 확인 전 · T-3) */
  | 'draft'
  /** ⚠️ 미확정 — 화면에 PLACEHOLDER로 보인다 */
  | 'placeholder'

/** 따라 말하는 한 구간 — 지금은 늘 문장 전체 (2026-11-24 만 4세 어절 끊기 없앰 · 모양은 그대로 둔다) */
export interface LinePart {
  text: string
}

/** 글자 조각 — sound가 있으면 살펴보는 글자 하나 (리포트 표시용 · 2026-12-04) */
export interface MarkedPart {
  text: string
  sound?: TargetSound
}

export interface TargetLine {
  /** 타깃 문장 = 자막 */
  text: string
  parts: LinePart[]
  /** 이 문장에서 살펴보는 소리와 그 소리가 든 낱말 (SPEC §3-2) */
  targets: { sound: TargetSound; word: string }[]
  /** 문장을 글자 조각으로 — 살펴보는 글자에 소리가 붙어 있다 */
  marked: MarkedPart[]
  source: ContentSource
}

/**
 * 아이 차례 하나 — 타깃 문장 하나.
 * 장면 · 캐릭터 대사(대본)는 화면 쪽 renderer/p05/script.ts 에 있다 (docs/P05_SCENARIO.md).
 */
export interface ScenarioTurn {
  line: TargetLine
}

export interface Scenario {
  job: JobId
  ageGroup: AgeGroup
  /** 아이 차례는 항상 2번 (타깃 문장 2개 — SPEC §2) */
  turns: [ScenarioTurn, ScenarioTurn]
}

// ────────────────────────────────────────────────────────────
// 4. 관찰 결과 (SPEC §3-1 — 「판정」이 아닌 「관찰」)
// ────────────────────────────────────────────────────────────

/**
 * 결과 표현은 2단계뿐이다 (CLAUDE.md 금지사항 8). 보호자에게 보이는 글자는 "잘 인식되었어요 / 잘 인식되지 않았어요"
 * (shared/report.ts · 2026-12-04 — 예전: "잘 인식됨 / 다르게 인식됨").
 * skipped = 소음 · 무음 등으로 살펴보지 못함(판단 보류) — 결과 단계가 아니다.
 *   2026-12-03 사용자 확정: 말하지 않은 문장도 분모에 넣는다 → 무음도 different다. 지금 문장 표에서는 skipped가 나오지 않는다 (phoneme.ts)
 * 문장의 주어는 아동이 아니라 AI의 인식이다. ("~하게 인식되었습니다")
 */
export type SoundResult = 'well' | 'different' | 'skipped'

export interface SoundObservation {
  sound: TargetSound
  /** 그 소리가 든 낱말 (목표 문장의 낱말이지, 아이가 낸 소리가 아니다) */
  word?: string
  result: SoundResult
}

export interface ObservationResult {
  /** 참고형 안내 구조임을 응답 스스로 명시한다 */
  type: 'reference'
  /** 진단이 아니다 — 항상 false. 이 값이 true가 되는 코드는 존재하면 안 된다 */
  diagnostic: false
  sounds: SoundObservation[]
}

/** 음도 요약 — 수치 · 그래프가 아니라 범주형만 낸다 (CLAUDE.md 금지사항 9) */
export type PitchSummary = 'stable' | 'varied' | 'unknown'

/**
 * 녹음 1건의 음향 특성 — **녹음 품질 · 기술 지표**이지 아동 평가가 아니다.
 * 리포트 · 서버로 보내지 않는다. 용도: 무음 · 클리핑 확인.
 */
export interface SpeechFeature {
  /** 0-based 순번 */
  index: number
  /** 전체 RMS 진폭 (0~1) */
  amplitudeRms: number
  /** 피크 진폭 (0~1) — 0.99 이상이면 클리핑 */
  peak: number
  /** 무음으로 판단된 20ms 프레임 비율 (0~1) */
  silenceRatio: number
  /** 소리가 난 프레임을 다 합친 시간(ms) — P-05 무음 검사에 쓴다 (말소리 기준 soundStartDb보다 큰 20ms 조각) */
  soundMs: number
  /** 무음 검사가 잰 바닥 잡음 (dBFS · 낮은 소리를 걸러 낸 크기 · 녹음이 너무 짧으면 없음) — 2026-12-07 */
  floorDb?: number
  /** 무음 검사의 말소리 기준 (dBFS · 바닥 + 10dB · -48 ~ -33) — 2026-12-07 */
  soundStartDb?: number
  pitchSummary: PitchSummary
  /** 분석에 쓸 만한 녹음인가 — 무음 · 클리핑이면 false */
  usable: boolean
}

/**
 * ⚠️ 여기에 점수 · 백분율 · 또래 비교 · 아동의 실제 인식 결과("사건→다건")를
 *    서버 · 리포트로 나가는 타입에 추가하지 말 것 — CLAUDE.md 금지사항 9.
 */

// ────────────────────────────────────────────────────────────
// 5. 보호자 리포트의 재료 — 문구 · 틀은 shared/report.ts (SPEC §4-2)
// ────────────────────────────────────────────────────────────

/** 리포트를 만드는 데 쓰는 것 전부 — 이름 · 이메일 · 받아쓴 글자는 들어가지 않는다 */
export interface ReportInput {
  ageGroup: AgeGroup
  job: JobId
  /** 체험한 날 (ISO) — 다시 보낼 때도 그날이다 */
  createdAt: string
  /** 'well'만 "잘 인식되었어요" — 나머지는 "잘 인식되지 않았어요" */
  sounds: SoundObservation[]
}

// ────────────────────────────────────────────────────────────
// 6. 세션 (PAGE_SPEC §5 — 화면 간 공유 상태)
// ────────────────────────────────────────────────────────────

export type KioskMode = 'A' | 'B'

/** 세션 폴더 경로 묶음 — 메인이 만들고 렌더러는 참조만 한다 */
export interface SessionPaths {
  /** YYYYMMDD-HHmmss-xxxx */
  sessionId: string
  root: string
  audioDir: string
  photoDir: string
  /** 촬영 장면 영상 — 기기 안에만, 체험이 끝나면 삭제 */
  videoDir: string
  outputDir: string
}

export interface Consents {
  guardian: true
  voice: true
  photo: true
}

/** P-02a — 보호자 이메일 확인 후 로컬에 저장. P-07 complete 때 같이 전송하고, 기기 result.json에 보관 일수까지 둔다 (2026-12-02). */
export interface GuardianLink {
  /** P-07 complete URL에 쓰는 세션 번호 (카카오 로그인 돌아오면 서버 발급 토큰으로 교체) */
  sessionToken: string
  /** P-07 complete data에 포함 — 기기에는 result.json에만 보관 일수까지 (2026-12-02 — 예전: 서버 전송 후 버린다). 로그에 쓰지 않는다 */
  email: string
  linkedAt: string
}

/** 따라 말한 한 구간의 결과 */
export interface SpeechPart {
  /** 이 구간의 목표 글자 */
  text: string
  /**
   * 남긴 녹음 (다시 말했으면 인식률이 높은 쪽) · 둘 다 무음이면 없음
   * 2026-12-02 결정: 이 녹음(문장마다 1개 · 최대 2개)을 서버로도 보낸다 — 2026-12-03 넣음 (main/reportAudio.ts ·
   *   메인이 회차 기록 result.json에 적힌 파일만 읽는다). 버린 쪽은 보내지 않는다
   */
  wav?: string
  /** 받아쓰기 — P-07 정밀 분석에도 쓴다. 서버로 보내지 않는다 */
  transcript?: string
  /** 다시 말하기 판단용 — 화면 · 서버로 보내지 않는다 */
  cer?: number
  retried: boolean
}

export interface SpeechLine {
  /** 타깃 문장 */
  line: string
  /** 지금은 늘 1개 (문장 전체 — 2026-11-24 만 4세 끊기 없앰) */
  parts: SpeechPart[]
}

export interface AnalysisState {
  status: 'running' | 'done' | 'failed'
  // 관찰 결과는 화면 상태에 두지 않는다 — result.json과 전송 요청으로만 간다 (CLAUDE.md 금지사항 7)
}

export interface Session {
  /** P-00에서 발급 — 메인의 세션 폴더와 1:1 */
  sessionId?: string
  paths?: SessionPaths
  createdAt?: string

  mode?: KioskMode // P-01

  // ── B모드 전용 ──
  consentAt?: string // P-02 (A는 동의 화면이 없어 비어 있다)
  consents?: Consents
  guardianLink?: GuardianLink // P-02a
  ageGroup?: AgeGroup // P-03
  speech?: SpeechLine[] // P-05 — 타깃 문장마다 (2개)

  // ── 공통 ──
  job?: JobId // P-04 — 1개
  photos?: string[] // P-06 — 원본 4컷
  composedPhoto?: string // P-06 — 4×6 가로 합성본 (1844×1240 · QR 없음)
  captureVideo?: string // P-06 — 촬영 장면 영상 (기기 안에만)

  // ── P-07 ──
  analysis?: AnalysisState
  reportSend?: { status: 'sending' | 'sent' | 'failed' }
  /** skipped = 하루 인쇄 한도에 닿아 인쇄하지 않음 (B · 사진은 메일로 — 2026-12-08) */
  print?: { status: 'printing' | 'done' | 'failed' | 'skipped' }
  /** P-07 — 하루 인쇄 한도에 닿아 사진을 메일로만 보낸다 (B · 2026-12-08). 분석이 두 번 다 실패하면 false로 돌아가 인쇄한다 */
  photoByMail?: boolean
}

// ────────────────────────────────────────────────────────────
// 7. 받아쓰기 (STT) — P-05에서 녹음마다 (main/stt.ts — 사이드카)
// ────────────────────────────────────────────────────────────

/** ⚠️ MOCK 전용 — 실제 받아쓰기 프로그램은 이 값을 무시한다 */
export type MockSttOutcome = 'pass' | 'fail' | 'silent'

export interface SttRequest {
  /** 세션 폴더 안의 WAV */
  wavPath: string
  /** 목표 글자 — 받아쓰기에 힌트로 준다 (SPEC §2 · 2026-11-20 결정) */
  targetText: string
  /** ⚠️ MOCK 전용 */
  mock?: {
    outcome: MockSttOutcome
    /** 개발용 버튼으로 직접 고른 경우 — 실제 무음 검사를 건너뛴다 */
    skipSilenceCheck?: boolean
  }
}

export interface SttResult {
  /** 무음이라 받아쓰지 않았다 */
  silent: boolean
  transcript?: string
  /** 글자 단위 CER (띄어쓰기 · 문장부호 무시). 인식률 = 1 − cer. 화면 · 서버로 내보내지 않는다 */
  cer?: number
  /** 받아쓰기에 걸린 시간 (D-01 측정용 — SPEC T-15) */
  elapsedMs: number
  /** mock 결과인가 — D-01 표시용 */
  mock: boolean
}

// ────────────────────────────────────────────────────────────
// 8. 정밀 분석 — P-07에서 촬영 뒤 (main/analysis.ts — 사이드카 음소 판정)
// ────────────────────────────────────────────────────────────

/** ⚠️ MOCK 전용 — 리포트 갈래를 모두 확인하기 위한 시나리오 토글 */
export type AnalysisScenario =
  | 'random'
  | 'all-well'
  | 'some-different'
  /** 전부 skipped (예전: 안내 리포트 경로 — 2026-12-04부터 '잘 인식되지 않았어요'와 같게 나온다) */
  | 'all-skipped'
  /** 분석 실패 → 인쇄하면서 한 번 더 분석, 또 실패하면 보내지 않는다 (2026-12-04) */
  | 'fail'

export interface AnalysisInput {
  sessionId: string
  ageGroup: AgeGroup
  job: JobId
  /** P-05 결과 — 남긴 WAV + 받아쓰기 */
  speech: SpeechLine[]
  /** ⚠️ 개발용. 진짜 분석은 개발 실행에서 'fail'만 따른다(분석 실패 흉내 · 2026-12-09) — 나머지 값과 설치판은 무시한다 */
  scenario?: AnalysisScenario
}

export interface AnalysisOutput {
  /** 남긴 녹음별 음향 특성 — 실측값. 리포트 · 서버로 넘기지 않는다 */
  speechFeatures: SpeechFeature[]
  observation: ObservationResult
  /**
   * 분석에 쓴 P-05 결과 — P-05에서 받아쓰기가 시간 안에 안 끝나 글자가 없던 녹음을 여기서 다시 받아쓴 것까지 채웠다
   * (2026-12-06). 회차 기록(result.json)에는 이것을 남긴다. 서버로 보내지 않는다 (받아쓰기 — 금지사항 4)
   */
  speech?: SpeechLine[]
  /** 소요 시간(ms) — B모드는 이만큼 사진이 늦게 나온다 (SPEC T-15) */
  elapsedMs: number
}

// ────────────────────────────────────────────────────────────
// 9. 하드웨어 · 환경 (D-01)
// ────────────────────────────────────────────────────────────

export interface EnvInfo {
  electron: string
  chrome: string
  node: string
  platform: string
  arch: string
  /** 세션 폴더들이 놓이는 루트 */
  dataRoot: string
  /** 설치판인가 (false = npm run dev) */
  packaged: boolean
  /** P-07 인쇄 기본값 — 설치판은 real, 개발 실행은 fake (MDV_PRINT로 덮어쓴다) */
  printMode: PrintMode
  /** B 회차를 기기에 두는 일수 — P-02 동의 문구에 그대로 쓴다 (관리자 화면에서 바꾼 값) */
  retentionDays: number
  /** exe 옆 kiosk.config.json 상태 — D-01 · D-02 경고용 (2026-12-02) */
  config: ConfigStatus
  /** 개발용 띠 · 화면별 개발용 줄을 보이나 (2026-12-10 · D-02에서 켜고 끈다) */
  devBar: boolean
}

/** kiosk.config.json 상태 — 값 자체(비밀번호)는 렌더러로 보내지 않는다 */
export interface ConfigStatus {
  /** 파일을 찾았는가 */
  found: boolean
  /** 읽은 파일 (못 찾았으면 첫 번째로 찾아본 자리) */
  path: string
  /** 찾아본 자리 전부 — 설치 폴더(exe 옆) · 앱 데이터 폴더 */
  searched: string[]
  /** 고쳐야 할 것 — 파일은 있는데 못 읽음 · 쓸 수 없는 kioskId · 화면 숫자판으로 못 치는 비밀번호 등 (D-01 · D-02에 띄운다) */
  problems: string[]
  kioskId: string
  /** 설정 파일에 적힌 서버 주소 — 없으면 가짜 서버(mock). 설치판은 주소가 없으면 전송이 실패로 남는다 */
  serverUrl?: string
  /** 지금 어느 서버로 보내나 — 개발 실행은 주소가 있어도 가짜로 시작한다 (개발용 띠의 서버 스위치 · 2026-12-03) */
  serverTarget: ServerTarget
  /** 관리자 비밀번호가 들어 있는가 (D-02를 열 수 있는가) */
  hasAdminPassword: boolean
}

/** fake = 종이를 쓰지 않고 인쇄 시간만 흉내 낸다. 화면에 반드시 표시한다 */
export type PrintMode = 'real' | 'fake'

/** 프린터 연결 방식 — Windows 포트명으로 판별한다 */
export type PrinterConnection = 'usb' | 'network' | 'virtual' | 'other'

export interface PrinterInfo {
  name: string
  displayName: string
  description: string
  isDefault: boolean
  /** Windows 포트명 (USB001 · WSD-… · PORTPROMPT: 등) */
  port?: string
  /** USB = 실물 직결 (DNP는 여기), network = 네트워크, virtual = PDF·XPS·팩스 등 */
  connection: PrinterConnection
  /** Windows가 오프라인으로 표시 중인가 */
  offline: boolean
}

export interface PrinterPaper {
  name: string
  widthIn: number
  heightIn: number
}

/** D-01 인쇄 점검 — 드라이버 용지 설정 */
export interface PrinterPaperInfo {
  printerName: string
  defaultPaper: PrinterPaper
  printableWidthIn: number
  printableHeightIn: number
  marginXIn: number
  marginYIn: number
  papers: PrinterPaper[]
}

// ────────────────────────────────────────────────────────────
// 10. 파일 저장 (녹음 · 촬영 · 영상)
// ────────────────────────────────────────────────────────────

/**
 * 렌더러는 getUserMedia로 PCM만 뽑아 넘긴다.
 * 리샘플링(→16kHz) · WAV 헤더 작성 · 디스크 IO는 전부 메인 (CLAUDE.md 금지사항 2)
 *
 * 파일명: 01_police.wav · 02_police.wav — 만 4세는 어절 순번(01-2_police.wav),
 *         다시 말한 녹음은 _retry (판단 직후 안 쓰는 쪽을 지운다)
 */
export interface SaveWavRequest {
  sessionId: string
  /** 0-based 문장 순번 (P-05는 0~1) */
  lineIndex: number
  /** 0-based 어절 순번 — 만 4세만. 문장 단위면 생략 */
  partIndex?: number
  /** 다시 말하기 녹음인가 */
  retry?: boolean
  jobId: JobId
  /** Float32 모노 PCM의 raw ArrayBuffer */
  pcm: ArrayBuffer
  /** 렌더러 AudioContext의 실제 샘플레이트 (예: 48000) */
  sampleRate: number
  /** 녹음 시 DSP 상태 기록 — D-01 on/off 비교용. 본 플로우에서는 항상 전부 false */
  dsp: DspFlags
}

/** ⚠️ 본 플로우에서는 반드시 전부 false — CLAUDE.md 금지사항 5 */
export interface DspFlags {
  noiseSuppression: boolean
  echoCancellation: boolean
  autoGainControl: boolean
}

export interface SavedFile {
  path: string
  bytes: number
  /** WAV 저장 시에만 — 저장한 PCM으로 바로 측정한 음향 특성 */
  quality?: SpeechFeature
}

export interface SavePhotoRequest {
  sessionId: string
  /** 0-based 컷 번호 (0~3). composed=true면 무시 */
  index: number
  /** data:image/png;base64,... */
  dataUrl: string
  /** true면 4×6 가로 합성본(fourcut.png)으로 저장 */
  composed?: boolean
}

/** P-06 촬영 장면 영상 — 기기 안에만 둔다 (서버로 보내지 않는다) */
export interface SaveVideoRequest {
  sessionId: string
  /** MediaRecorder가 만든 webm 바이트 */
  data: ArrayBuffer
}

// ────────────────────────────────────────────────────────────
// 10-1. 카메라 사이드카 (CameraHost.exe — R100은 UVC가 아니라 EDSDK로 제어)
// ────────────────────────────────────────────────────────────

/** fake = 실물 없는 검증용. 화면에 반드시 표시한다 (실제 촬영 오인 방지) */
export type CameraBackend = 'fake' | 'edsdk'

export interface CameraInfo {
  model: string
  photoWidth: number
  photoHeight: number
  liveViewWidth: number
  liveViewHeight: number
}

export interface CameraStatus {
  /** unavailable = 사이드카를 띄울 수 없음 (exe 없음·기동 실패) */
  state: 'unavailable' | 'disconnected' | 'connected' | 'liveview'
  backend?: CameraBackend
  info?: CameraInfo
  /** unavailable일 때 개발자용 사유 */
  reason?: string
}

export interface CameraLiveView {
  /** http://127.0.0.1:<port>/live/<token> — <img src>로 받는 MJPEG 스트림 */
  url: string
}

export interface CameraCaptureRequest {
  sessionId: string
  /** 0-based 컷 번호 (0~3). 저장 경로는 메인이 정한다 */
  index: number
}

export interface CameraCaptureResult extends SavedFile {
  width: number
  height: number
}

/** D-01 실카메라 자가진단 — 항목별 결과 */
export type SelfTestVerdict = 'pass' | 'warn' | 'fail'

export interface SelfTestItem {
  name: string
  verdict: SelfTestVerdict
  detail: string
}

export interface CameraSelfTestReport {
  /** 항목 중 가장 나쁜 결과 */
  verdict: SelfTestVerdict
  items: SelfTestItem[]
  /** 결과 폴더 (바탕화면) — 사진·결과.txt·camera.log */
  dir: string
}

/** 메인 → 렌더러 푸시 */
export interface CameraEvent {
  /** disconnected = USB 분리 등 / host-exit = 사이드카가 예기치 않게 종료 */
  type: 'disconnected' | 'host-exit'
  message: string
}

// ────────────────────────────────────────────────────────────
// 11. 네컷 PDF · 인쇄
// ────────────────────────────────────────────────────────────

/** 네컷 이미지를 4×6 가로 풀블리드 PDF로 감싼다 (돌리지 않고 1:1) */
export interface RenderPhotoPdfRequest {
  sessionId: string
  /** 합성된 네컷 PNG 절대경로 */
  imagePath: string
}

export interface PrintRequest {
  /** 인쇄할 PDF 절대경로 */
  pdfPath: string
  /** 미지정 시 OS 기본 프린터 */
  printerName?: string
  /** 손님 네컷 (P-07) — 하루 인쇄 수에 센다. D-01 테스트 인쇄는 넣지 않는다 (2026-12-08) */
  customer?: boolean
}

/** 하루 인쇄 한도 (2026-12-08 · SPEC 12-08) — 손님 네컷만 센다 */
export interface DailyPrintStatus {
  /** 키오스크 PC 날짜 YYYY-MM-DD */
  day: string
  /** 오늘 인쇄 요청이 성공한 손님 네컷 수 */
  printed: number
  /** 하루 한도 (관리자 화면 · 기본 50 — 2026-12-10) */
  limit: number
  /** printed >= limit 또는 남은 용지 0장(paperOut) — A를 막고 B는 사진을 메일로만 (인쇄 마감) */
  reached: boolean
  /** 관리자 화면에서 맞춘 남은 용지가 0장 — 한도와 같은 인쇄 마감이 된다 (2026-12-10 사용자 · 맞춘 적 없으면 "모름"이라 false) */
  paperOut: boolean
  /** 개발 실행에서 개발용 띠가 넣은 가짜 장수 (2026-12-09 · 메모리에만 · 다시 켜면 사라짐) */
  fake?: boolean
}

export interface PrintResult {
  ok: boolean
  printerName?: string
  /** 실패 시 사용자 노출용이 아닌 개발자용 메시지 (M-02는 별도 문구) */
  error?: string
}

// ────────────────────────────────────────────────────────────
// 12. 백엔드 서버 (SPEC §6 — 2026-12-02 PR #2: 실제 서버의 complete 하나 · 개발 실행은 가짜 서버(mock)로 시작하고 개발용 띠의 서버 스위치를 켜야 진짜 (2026-12-03 · main/config.ts serverTarget) — 예전: API 합의 전(T-14)이라 mock)
//     키오스크 몫: 회차 만들기 → 리포트 PDF 만들기(2026-12-04 · main/reportPdf.ts) → 네컷 · PDF · 데이터 · 남긴 녹음 보내기 (SPEC §6-1)
//     (2026-12-02 — 예전: 세션 열기 → 데이터 보내기 → 세션 닫기. 서버 세션 열기 · 닫기는 없다)
// ────────────────────────────────────────────────────────────

/** 서버 요청이 실패한 까닭 — 개발자용. 아이 화면에는 그대로 내보내지 않는다 */
export type ServerFailReason = 'offline' | 'timeout' | 'server' | 'rejected' | 'pdf'

export type ServerResult<T = unknown> =
  | ({ ok: true } & T)
  | { ok: false; reason: ServerFailReason; error?: string }

/**
 * P-02a 주소 확인 창의 [맞아요] — 이메일 형식만 확인하고 이 회차에 붙여 둔다. 서버를 부르지 않는다 (SPEC §6-4 · 2026-12-02 PR #2 —
 *   예전: 보호자 이메일과 함께 서버 세션을 연다). 가짜 서버로 보내는 개발 실행에서만 가짜 서버가 세션을 여는 흉내를 낸다.
 * 이메일은 P-07 complete의 data에 실어 보내고, B모드는 기기 result.json에 최대 3일 둔다 (2026-12-02 — 예전: 보낸 뒤 기기에 남기지 않는다). 로그에는 쓰지 않는다
 */
export interface OpenSessionRequest {
  email: string
}

/** P-02a 결과 — 실제 서버 경로는 서버를 부르지 않고 'local'을 돌려준다 (회차 번호는 키오스크의 sessionId · 2026-12-02 PR #2 — 예전: 서버가 세션 번호를 준다). mock 경로만 가짜 번호를 준다 */
export type OpenSessionResult = ServerResult<{
  sessionToken: string
}>

/**
 * 렌더러 → 메인: 리포트 데이터 전송 요청.
 * 네컷 · 남긴 녹음은 메인이 세션 폴더에서 읽고 리포트 PDF는 메인이 만들어 붙인다 — 렌더러는 파일 경로를 넘기지 않는다.
 */
export interface SendReportRequest {
  sessionId: string
  sessionToken: string
  /** P-07 complete data에 포함 — 기기에는 result.json에만 보관 일수까지 (2026-12-02 — 예전: 서버 전송 후 버린다) */
  email: string
  createdAt: string
  ageGroup: AgeGroup
  job: JobId
  /** 타깃 문장 2개 (speech[].line) */
  lines: string[]
  observation: ObservationResult
  /** 체험 시작(createdAt)부터 분석이 끝나 보내기 직전까지 (초) — 다시 보낼 때는 처음 값 그대로 */
  durationSeconds: number
}

/**
 * 메인 → 서버: complete 요청의 `data` (SPEC §6-2 · 개발 서버 API 설명 2026-12-04 확인). 네컷 · 리포트 PDF · 남긴 녹음은 파일 칸으로 따로 나간다.
 * ⚠️ 이 표에 없는 것은 data로 나가지 않는다 — 개별 사진 · 촬영 영상 · 인식된 글자 · 점수를 보내지 않는다 (CLAUDE.md 금지사항 4 · 9)
 */
export interface ReportData {
  /** 어느 키오스크의 회차인가 (서버 선택 칸 · 2026-12-04 스웨거에 추가됨) — 회차 번호의 앞머리(kiosk.config.json kioskId) */
  kioskId: string
  email: string
  /** "4" · "5" · "6+" (2026-12-04 서버 완료판 — 그 전 같은 날 하루는 age 숫자 4 · 5 · 6이었다) */
  ageGroup: AgeGroup
  job: JobId
  /** 현지 시각 "2026-12-03T15:30:00" — 시간대 표시 없음 */
  createdAt: string
  durationSeconds: number
  /** 타깃 문장 2개 */
  lines: string[]
  /** sound "ㄹ" · "ㅅ·ㅆ" · result well · different (2026-12-04 서버 완료판 — 그 전 하루는 "ㅅ" · recognized였다) */
  observations: { sound: TargetSound; result: 'well' | 'different' }[]
}

/** target — 이번에 실제로 어느 쪽으로 보냈나 (회차 기록에 적어 다시 보내기가 섞이지 않게 한다 · 2026-12-03) */
export type SendReportResult = ServerResult & { target?: ServerTarget }

// ────────────────────────────────────────────────────────────
// B모드 기기 보관 · 다시 보내기 · 관리자 화면 (2026-12-02 — SPEC §6-1 · §10-2 · PAGE_SPEC D-02)
// ────────────────────────────────────────────────────────────

/** 보관 회차의 전송 상태 — none: 보낼 것이 없다(분석 실패 · 이메일 없음) */
export type RetainedSendStatus = 'pending' | 'sent' | 'failed' | 'none'

/**
 * 렌더러 → 메인: P-07 분석이 끝나면(성공 · 실패 모두) 회차 폴더에 result.json을 남긴다.
 * ⚠️ 기기 안에만 남는다 — 서버로 보내는 길(SendReportRequest)과 따로 둔다 (받아쓰기 · cer는 서버로 가지 않는다)
 *    2026-12-02 결정: result.json은 그대로 기기 안에만 남지만, 남긴 녹음 파일(최대 2개)은 서버로도 보낸다 — 2026-12-03 넣음.
 *    ⚠️ 여기에 적힌 녹음(speech의 wav)이 곧 "서버로 보낼 녹음"이다 — 메인이 result.json의 이 목록만 보고 고른다 (main/reportAudio.ts)
 */
export interface SaveResultRequest {
  sessionId: string
  createdAt: string
  ageGroup: AgeGroup
  job: JobId
  /** 타깃 문장 2개 */
  lines: string[]
  /** P-05 결과 — 받아쓰기 · cer · 다시 말했는지 · 남긴 녹음 (메인이 파일 이름만 남긴다) */
  speech: SpeechLine[]
  analysis: 'done' | 'failed'
  observation?: ObservationResult
  durationSeconds?: number
  /** P-02a 보호자 이메일 — 다시 보내기에 쓴다 (보관 일수까지) */
  email?: string
}

/** 회차 폴더의 result.json — 보관 일수가 지나면 폴더째 지운다 */
export interface SessionResultRecord {
  version: 1
  sessionId: string
  /** 남긴 시각 — 보관 일수를 여기서 센다 */
  savedAt: string
  /** 남길 때의 보관 일수 (그 보호자가 동의한 기간) — 설정을 올려도 이 회차는 이 일수를 넘기지 않는다 */
  retentionDays?: number
  createdAt: string
  ageGroup: AgeGroup
  job: JobId
  lines: string[]
  speech: {
    line: string
    text: string
    transcript?: string
    cer?: number
    retried: boolean
    /** 회차 폴더 audio/ 안의 파일 이름 */
    wav?: string
  }[]
  analysis: 'done' | 'failed'
  /** 리포트 PDF는 남기지 않는다 — 다시 보낼 때 이 결과로 다시 만든다 (2026-12-04) */
  observation?: ObservationResult
  /** 2026-12-04 전의 기록에는 없다 */
  durationSeconds?: number
  email?: string
  send: {
    status: RetainedSendStatus
    attempts: number
    lastAttemptAt?: string
    lastReason?: ServerFailReason
    sentAt?: string
    /**
     * 이 회차가 어느 서버의 것인가 (2026-12-03) — 남길 때의 서버, 보낸 뒤에는 마지막으로 보낸 서버. 설치판은 늘 'real'.
     * 개발 실행의 다시 보내기는 지금 서버와 같은 것만 보낸다 (retention.ts) — 없으면(예전 기록) 개발 실행에서는 다시 보내지 않는다
     */
    target?: ServerTarget
  }
}

/** D-02 보관 목록 한 줄 — 관찰 결과 · 받아쓰기는 넣지 않는다 (PAGE_SPEC D-02 주의) */
export interface RetainedItem {
  sessionId: string
  savedAt: string
  /** 이 시각이 지나면 지운다 */
  expiresAt: string
  ageGroup: AgeGroup
  job: JobId
  analysis: 'done' | 'failed'
  send: RetainedSendStatus
  attempts: number
  lastAttemptAt?: string
  /** 가린 이메일 (pa***@gmail.com) */
  emailMasked?: string
  /** 지금 저장 폴더가 아닌 곳(예전 폴더 · 기본 위치)에 남은 것 — 보관 일수대로 지우고, 못 보낸 것은 거기서도 다시 보낸다 */
  inPastFolder: boolean
}

export interface AdminStatus {
  config: ConfigStatus
  retentionDays: number
  /** 지금 쓰는 저장 폴더 */
  dataDir: string
  /** 바꿔 둔 폴더 — 다시 시작하면 적용 (없으면 undefined) */
  pendingDataDir?: string
  /** 다음 자동 지우기 (1시간 간격) · 다음 자동 다시 보내기 (하루 간격) */
  nextCleanupAt?: string
  nextResendAt?: string
  /** 남은 용지 장수 (2026-12-03 · 앱이 세는 값) — 직원이 한 번도 맞추지 않았으면 없다 */
  paperLeft?: number
  /** 오늘 인쇄 수 · 하루 한도 (2026-12-08) */
  dailyPrint: DailyPrintStatus
  /** 개발용 띠를 보이나 (2026-12-10) */
  devBar: boolean
  /** 지금 키오스크 모드인가 (2026-12-10) */
  kioskMode: boolean
  /** MDV_KIOSK 환경변수로 정해져 화면에서 못 바꾼다 */
  kioskForced?: boolean
  /** 앱 버전 (package.json · 2026-12-10 사용자 "관리자 페이지에 버전 몇인지") */
  appVersion: string
  /** 설치판인가 (아니면 개발 실행) */
  packaged: boolean
  items: RetainedItem[]
}

export type AdminUnlockResult = { ok: true } | { ok: false; waitSeconds?: number }

/** admin.keepAlive — D-01을 관리자 화면 안에 둔다 (2026-12-04) */
export interface AdminKeepAlive {
  /** 비밀번호를 맞혀 열려 있다 (이번 확인으로 10분을 다시 센다) */
  unlocked: boolean
  /** 설치판 — D-01 · 폴더 열기에 비밀번호가 필요하다 (개발 실행은 false) */
  required: boolean
}

export interface AdminResendSummary {
  tried: number
  sent: number
  failed: number
  /** 개발 실행에서만 — 지금 서버(가짜/진짜)의 것이 아니라서 건너뛴 회차 */
  otherServer?: number
}

export type AdminChooseDirResult =
  | { ok: true; dataDir: string; restartNeeded: true }
  | { ok: false; canceled?: true; error?: string }

/** 어느 서버로 보내나 — mock: 앱 안의 가짜 서버(메일이 나가지 않는다) · real: 설정 파일의 진짜 서버 */
export type ServerTarget = 'mock' | 'real'

/** 개발용 띠의 서버 스위치 상태 (2026-12-03 · main/config.ts) */
export interface ServerTargetState {
  target: ServerTarget
  /** 설치판인가 — 설치판은 늘 설정 파일대로이고 스위치를 듣지 않는다 */
  packaged: boolean
  /** 바꿀 수 있는가 — 개발 실행이고 설정 파일에 주소가 있을 때만 */
  switchable: boolean
  /** 설정 파일의 서버 주소 — 개발 실행에서만 준다 (설치판은 관리자 화면에서만 보인다). 없으면 진짜로 바꿀 수 없다 */
  url?: string
}

/** ⚠️ MOCK 전용 — 개발용 서버 흉내 조작 (DevBar · P-02a 개발용 버튼) */
export interface MockServerState {
  /** offline이면 모든 요청이 연결 실패로 끝난다 */
  network: 'online' | 'offline'
}

// ────────────────────────────────────────────────────────────
// 13. IPC 채널
// ────────────────────────────────────────────────────────────

export const IPC = {
  SYSTEM_ENV_INFO: 'system:envInfo',
  SYSTEM_LIST_PRINTERS: 'system:listPrinters',
  SYSTEM_PRINTER_PAPER: 'system:printerPaper',
  SYSTEM_SET_FULLSCREEN: 'system:setFullscreen',
  /** D-01 — 채집한 WAV를 탐색기에서 열어보기 위한 개발 편의 기능 */
  SYSTEM_REVEAL_PATH: 'system:revealPath',

  SESSION_BEGIN: 'session:begin',
  /** 세션 폴더 전체 삭제 (손님 회차는 SESSION_FINISH) */
  SESSION_PURGE: 'session:purge',
  /** M-03 · 새 손님 — 회차 정리: result.json 있는 B 회차는 개별 사진 · 영상 · PDF만, 나머지는 폴더째 (2026-12-02) */
  SESSION_FINISH: 'session:finish',
  /** P-07 — 분석 결과를 회차 폴더 result.json에 남긴다 (B · 보관 일수까지) */
  RESULT_SAVE: 'result:save',

  /** D-02 [관리자] (2026-12-02) — 비밀번호 확인 뒤 10분 동안만 나머지가 열린다 */
  ADMIN_UNLOCK: 'admin:unlock',
  ADMIN_LOCK: 'admin:lock',
  ADMIN_STATUS: 'admin:status',
  ADMIN_SET_RETENTION: 'admin:setRetention',
  ADMIN_SET_PAPER_LEFT: 'admin:setPaperLeft',
  ADMIN_SET_DAILY_PRINT_LIMIT: 'admin:setDailyPrintLimit',
  /** D-02 개발용 띠 켜기 · 끄기 (2026-12-10) */
  ADMIN_SET_DEV_BAR: 'admin:setDevBar',
  /** D-02 키오스크 모드 켜기 · 끄기 (2026-12-10) */
  ADMIN_SET_KIOSK_MODE: 'admin:setKioskMode',
  ADMIN_CHOOSE_DATA_DIR: 'admin:chooseDataDir',
  ADMIN_RESEND_NOW: 'admin:resendNow',
  ADMIN_DELETE_ALL: 'admin:deleteAll',
  ADMIN_RESTART: 'admin:restart',
  /** D-02 [최소화] · [앱 종료] (2026-12-10 — 키오스크 모드라 창 단추가 없다) */
  ADMIN_MINIMIZE: 'admin:minimize',
  ADMIN_QUIT: 'admin:quit',
  /** 앱 · 카메라 로그를 바탕화면 폴더로 꺼낸다 (2026-12-04 · 키오스크 실기 시험) */
  ADMIN_EXPORT_LOGS: 'admin:exportLogs',
  /** D-02 설정 상태 — kiosk.config.json 폴더 열기 (2026-12-10) */
  ADMIN_OPEN_CONFIG_FOLDER: 'admin:openConfigFolder',
  /** D-02 저장 폴더 — 지금 쓰는 회차 폴더를 탐색기로 연다 (2026-12-10) */
  ADMIN_OPEN_DATA_FOLDER: 'admin:openDataFolder',
  /** 지금 관리자 잠금이 풀려 있나 — 풀려 있으면 시간을 늘린다 (2026-12-04 · D-01이 관리자 화면 안으로) */
  ADMIN_KEEP_ALIVE: 'admin:keepAlive',

  RECORDING_SAVE_WAV: 'recording:saveWav',
  /** D-01 — 저장된 WAV를 되읽어 청음 확인 */
  RECORDING_READ_WAV: 'recording:readWav',
  /** P-05 — 다시 말하기로 안 쓰게 된 녹음을 바로 지운다 */
  RECORDING_DELETE_WAV: 'recording:deleteWav',

  /** main/stt.ts — 파이썬 사이드카(faster-whisper)로 받아쓴다 */
  STT_TRANSCRIBE: 'stt:transcribe',

  PHOTO_SAVE: 'photo:save',
  /** 촬영 원본을 되읽어 네컷으로 합성한다 */
  PHOTO_READ: 'photo:read',
  PHOTO_RENDER_PDF: 'photo:renderPdf',

  /** P-06 촬영 장면 영상 저장 · P-07 재생용 되읽기 */
  VIDEO_SAVE: 'video:save',
  VIDEO_READ: 'video:read',

  CAMERA_STATUS: 'camera:status',
  CAMERA_CONNECT: 'camera:connect',
  CAMERA_LIVE_START: 'camera:liveStart',
  CAMERA_LIVE_STOP: 'camera:liveStop',
  CAMERA_CAPTURE: 'camera:capture',
  /** D-01 — 가짜 카메라의 USB 분리 흉내 (오류 경로 확인용) */
  CAMERA_SIMULATE_DISCONNECT: 'camera:simulateDisconnect',
  /** D-01 — 실카메라 자가진단 (연결·라이브뷰·4컷·로그를 바탕화면 폴더로) */
  CAMERA_SELF_TEST: 'camera:selfTest',
  /** D-01 — 자가진단 결과 폴더 / 카메라 로그 폴더 열기 */
  CAMERA_OPEN_FOLDER: 'camera:openFolder',
  /** 메인 → 렌더러 푸시 (handle이 아니라 send) */
  CAMERA_EVENT: 'camera:event',

  /** main/analysis.ts — 사이드카 음소 판정 · 문장마다 */
  ANALYSIS_RUN: 'analysis:run',

  PRINT_SILENT: 'print:silent',
  /** 하루 인쇄 한도 — P-01 · P-07이 읽는다 (잠금 없음 · 읽기만) */
  PRINT_DAILY: 'print:daily',
  /** 개발 실행만 — 오늘 인쇄 장수를 가짜로 넣기 (null = 진짜 장수로) · 설치판은 거절 */
  PRINT_DEV_SET_TODAY: 'print:devSetToday',

  // ── 백엔드 서버 (main/server.ts — 진짜 서버 또는 가짜 서버(mock) · main/config.ts serverTarget) ──
  SERVER_OPEN_SESSION: 'server:openSession',
  SERVER_SEND_REPORT: 'server:sendReport',
  SERVER_CLOSE_SESSION: 'server:closeSession',
  /** D-01 리포트 PDF 점검 — 개발 실행에서만 */
  REPORT_OPEN_SAMPLE: 'report:openSample',
  /** ⚠️ MOCK 전용 — 서버 연결 끊김 흉내 */
  SERVER_MOCK_GET: 'server:mockGet',
  SERVER_MOCK_SET: 'server:mockSet',
  /** 개발용 띠의 서버 스위치 — 가짜 / 진짜 (개발 실행에서만 바뀐다) */
  SERVER_TARGET_GET: 'server:targetGet',
  SERVER_TARGET_SET: 'server:targetSet',
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]

/** preload가 contextBridge로 노출하는 표면 — window.api */
export interface KioskApi {
  system: {
    envInfo(): Promise<EnvInfo>
    listPrinters(): Promise<PrinterInfo[]>
    /** D-01 — 드라이버 기본 용지·용지 목록 조회 */
    printerPaper(printerName: string): Promise<PrinterPaperInfo>
    setFullscreen(on: boolean): Promise<void>
    /** 탐색기에서 해당 파일/폴더를 연다 (개발 편의) */
    revealPath(path: string): Promise<void>
  }
  session: {
    /** prefix를 주면 sessionId 앞에 붙는다. D-01은 'dev'를 써서 플로우 세션과 구분한다. */
    begin(prefix?: string): Promise<SessionPaths>
    /** 세션 폴더 전체 삭제 */
    purge(sessionId: string): Promise<void>
    /** M-03 · 새 손님 — 회차 정리 (B 보관분은 남긴다) */
    finish(sessionId: string): Promise<void>
  }
  result: {
    /** P-07 — 분석 결과를 회차 폴더에 남긴다 (B) */
    save(req: SaveResultRequest): Promise<void>
  }
  admin: {
    /** 비밀번호가 맞으면 ok — 10분 동안 나머지 admin.* 가 열린다. 거듭 틀리면 잠시 막힌다 (waitSeconds) */
    unlock(password: string): Promise<AdminUnlockResult>
    lock(): Promise<void>
    status(): Promise<AdminStatus>
    setRetentionDays(days: number): Promise<AdminStatus>
    /** 남은 용지 장수를 맞춘다 (새 롤 = 400) */
    setPaperLeft(sheets: number): Promise<AdminStatus>
    /** 하루 인쇄 한도 (0~400 · 2026-12-08) */
    setDailyPrintLimit(limit: number): Promise<AdminStatus>
    /** 개발용 띠 · 화면별 개발용 줄을 켜고 끈다 (2026-12-10) */
    setDevBar(on: boolean): Promise<AdminStatus>
    /** 키오스크 모드를 켜고 끈다 — 바로 창에 적용 (2026-12-10) */
    setKioskMode(on: boolean): Promise<AdminStatus>
    chooseDataDir(): Promise<AdminChooseDirResult>
    resendNow(): Promise<AdminResendSummary>
    deleteAll(): Promise<number>
    restart(): Promise<void>
    /** 창을 내린다 — 키오스크를 잠깐 풀고 (다시 올리면 키오스크로) · 2026-12-10 */
    minimize(): Promise<void>
    /** 앱을 끈다 (2026-12-10) */
    quit(): Promise<void>
    /** 앱 · 카메라 로그를 바탕화면 MDV-로그-날짜 폴더로 복사하고 연다 — 만든 폴더 경로 */
    exportLogs(): Promise<string>
    /** kiosk.config.json이 있는 폴더를 탐색기로 연다 (없으면 찾는 자리 폴더) — 연 경로 */
    openConfigFolder(): Promise<string>
    /** 지금 쓰는 저장 폴더(회차 폴더가 쌓이는 곳)를 탐색기로 연다 — 연 경로 (2026-12-10) */
    openDataFolder(): Promise<string>
    /**
     * 지금 관리자 잠금 상태 (2026-12-04). 풀려 있으면 그 자리에서 10분을 다시 센다.
     * unlocked = 비밀번호를 맞혀 열려 있다 · required = 설치판이라 D-01 · 폴더 열기에 비밀번호가 필요하다
     */
    keepAlive(): Promise<AdminKeepAlive>
  }
  recording: {
    saveWav(req: SaveWavRequest): Promise<SavedFile>
    /** 저장된 WAV 원본 바이트 (decodeAudioData로 재생) */
    readWav(path: string): Promise<ArrayBuffer>
    /** 세션 폴더 안의 WAV 하나를 지운다 */
    deleteWav(path: string): Promise<void>
  }
  stt: {
    /** src/main/stt.ts — 무음 검사 뒤 사이드카로 받아쓴다 (실제) */
    transcribe(req: SttRequest): Promise<SttResult>
  }
  photo: {
    save(req: SavePhotoRequest): Promise<SavedFile>
    /** 세션 폴더 안의 사진 원본 바이트 */
    read(path: string): Promise<ArrayBuffer>
    renderPdf(req: RenderPhotoPdfRequest): Promise<SavedFile>
  }
  video: {
    save(req: SaveVideoRequest): Promise<SavedFile>
    /** 세션 폴더 안의 촬영 영상 바이트 */
    read(path: string): Promise<ArrayBuffer>
  }
  camera: {
    status(): Promise<CameraStatus>
    connect(): Promise<CameraStatus>
    /** 연결이 안 되어 있으면 먼저 연결한다 */
    startLiveView(): Promise<CameraLiveView>
    stopLiveView(): Promise<void>
    capture(req: CameraCaptureRequest): Promise<CameraCaptureResult>
    simulateDisconnect(): Promise<void>
    /** 실카메라 자가진단 — 셔터가 4번 눌린다 */
    selfTest(): Promise<CameraSelfTestReport>
    openFolder(which: 'test' | 'logs'): Promise<void>
    /** 해제 함수를 돌려준다 */
    onEvent(listener: (event: CameraEvent) => void): () => void
  }
  analysis: {
    /** src/main/analysis.ts — 사이드카 음소 판정 · 문장마다 */
    run(req: AnalysisInput): Promise<AnalysisOutput>
  }
  print: {
    silent(req: PrintRequest): Promise<PrintResult>
    /** 오늘 손님 네컷 인쇄 수 · 한도 (2026-12-08) */
    daily(): Promise<DailyPrintStatus>
    /** 개발 실행만 (2026-12-09) — 오늘 인쇄 장수를 가짜로 넣는다. null이면 진짜 장수로 되돌린다 */
    devSetToday(printed: number | null): Promise<DailyPrintStatus>
  }
  report: {
    /** D-01 — 리포트 PDF를 임시 폴더에 만들어 연다. 설치판에서는 실패한다 */
    openSample(input: ReportInput): Promise<string>
  }
  /** 진짜 서버 또는 가짜 서버(mock) — 어느 쪽인지는 메인이 정한다 (main/config.ts serverTarget) */
  server: {
    openSession(req: OpenSessionRequest): Promise<OpenSessionResult>
    sendReport(req: SendReportRequest): Promise<SendReportResult>
    closeSession(sessionToken: string): Promise<void>
    /** ⚠️ MOCK 전용 */
    mockGet(): Promise<MockServerState>
    mockSet(state: Partial<MockServerState>): Promise<MockServerState>
    /** 개발용 띠의 서버 스위치 — 설치판에서는 targetSet이 실패한다 */
    targetGet(): Promise<ServerTargetState>
    targetSet(target: ServerTarget): Promise<ServerTargetState>
  }
}
