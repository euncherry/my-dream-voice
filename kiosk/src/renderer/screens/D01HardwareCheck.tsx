/**
 * D-01 [하드웨어 체크] — 직원용 · 관리자 화면 안 (PAGE_SPEC §3 D-01 · V2_PLAN §3 D-01 행)
 *
 * 2026-12-04: 앱을 켜면 이 화면이 아니라 P-00[대기]가 뜬다. 이 화면은 D-02[관리자] → [하드웨어 점검]으로 들어온다.
 * 관리자 화면과 같은 규칙이다 —
 *   - 설치판은 관리자 잠금이 풀려 있어야 들어온다. 잠겨 있으면(개발용 띠로 건너왔을 때 등) 비밀번호 창(D-02)으로 보낸다.
 *     개발 실행은 막지 않는다 (메인 admin.ts의 폴더 열기 규칙과 같다)
 *   - 잠금이 풀려 있는 동안 [폴더 열기]가 된다 · 손대는 동안 잠금 시간을 늘린다 (admin.keepAlive)
 *   - 관리자 화면(D-02)으로 돌아가는 게 아니면 떠날 때 잠근다 (store/session.ts) · 화면을 다시 읽으면 메인이 잠근다 (index.ts)
 *   - 손대지 않으면 대기 화면으로 돌아간다 — 다만 D-02의 60초보다 길게 둔다(IDLE_MS). 카메라 자가진단 ·
 *     녹음처럼 손을 떼고 기다리는 점검이 있어서다
 *
 * 키오스크에서 검증된 화면이다. v2에서는 타입만 맞췄고 동작은 그대로 둔다.
 *   1. 연결된 카메라/마이크/스피커 장치 목록이 표시된다
 *   2. 카메라 프리뷰가 뜨고, 요청 해상도가 실제로 적용된 값으로 표시된다
 *   3. 마이크 레벨 미터가 실시간으로 움직인다
 *   4. DSP 3종 off 상태로 녹음되고, on/off 비교 녹음이 가능하다
 *   5. 스피커 테스트음이 재생된다
 *   6. USB 재연결 후에도 장치를 다시 찾을 수 있다 (deviceId 유지 여부 기록)
 *
 * v2에서 덧붙인 것 (PAGE_SPEC D-01 「v2 할 일」)
 *   - 받아쓰기 · 인식률 점검 — components/SttCheckPanel.tsx (⚠️ 받아쓰기는 아직 MOCK)
 *   - 목소리 크기 재기 — components/VoiceLevelPanel.tsx (P-05 "준비 완료!" 연습의 크게 / 작게 기준 맞추기)
 *   - 분석 소요 시간 · IPC 확인 — window.api.analysis.run (⚠️ 관찰 결과 · 지연은 아직 MOCK · SPEC T-15)
 *   - 보호자 리포트 PDF 확인 — components/ReportPdfPanel.tsx (개발 실행에서만)
 *
 * 여기서 채집한 WAV가 받아쓰기 · 분석 프로그램(파이썬)을 붙일 때 점검 입력이 된다.
 * 세션 폴더는 'dev-' 접두사로 만들어 M-03[완료 안내]에서 지우는 체험 세션과 구분한다.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CameraHostPanel } from '../components/CameraHostPanel'
import { PrintTestPanel } from '../components/PrintTestPanel'
import { ReportPdfPanel } from '../components/ReportPdfPanel'
import { Screen } from '../components/Screen'
import { SttCheckPanel } from '../components/SttCheckPanel'
import { VoiceLevelPanel } from '../components/VoiceLevelPanel'
import { useSession } from '../store/session'
import { useDevices } from '../audio/useDevices'
import { DSP_OFF, useAudioCapture } from '../audio/useAudioCapture'
import { playSavedWav, playSpeakerTest, stopAll } from '../audio/playback'
import { FOURCUT, RESOLUTION_PRESETS, type ResolutionPreset } from '@shared/constants'
import { scenarioFor } from '@shared/jobs'
import type {
  AgeGroup,
  AnalysisInput,
  AnalysisOutput,
  DspFlags,
  EnvInfo,
  JobId,
  PrinterConnection,
  PrinterInfo,
  SessionPaths,
  SpeechFeature,
  SpeechLine,
} from '@shared/types'

/**
 * 네컷 인쇄에 필요한 사진 칸 1개 크기 — 카메라 프리뷰 해상도를 견주는 기준.
 * ⚠️ 칸 좌표는 임시값이다 (가로 칸 726×546 — 디자이너 값이 오면 constants.ts만 바뀐다 · SPEC §4-1)
 */
/** 가장 큰 사진 칸 — 직업 프레임마다 칸이 다를 수 있어(FOURCUT.cellsByJob) 그중 세로가 가장 긴 것으로 잰다 */
const CUT = [...FOURCUT.cells, ...Object.values(FOURCUT.cellsByJob).flat()].reduce((a, b) => (b.height > a.height ? b : a))

interface Recorded {
  path: string
  bytes: number
  durationSec: number
  dsp: DspFlags
  sourceRate: number
  /** 저장 시 메인이 실측한 음향 특성 (진폭·무음·음도) */
  quality?: SpeechFeature
}

const PRINTER_CONNECTION_LABEL: Record<PrinterConnection, string> = {
  usb: 'USB 연결',
  network: '네트워크',
  virtual: '가상 프린터',
  other: '기타',
}

/**
 * 「분석 소요 시간 · IPC 확인」용 — 녹음한 WAV를 이 직업 · 연령 시나리오의 문장 1 · 2에 순서대로 붙인다.
 * D-01은 직업 · 연령과 무관하다 — 요청 모양을 채우기 위한 값일 뿐이다.
 */
const CHECK_JOB: JobId = 'police'
const CHECK_AGE: AgeGroup = '6+'

/** 손대지 않으면 대기 화면으로 (D-02는 60초 — 여기는 기다리는 점검이 있어 더 길게) */
const IDLE_MS = 3 * 60_000
/** 손대는 동안 메인의 관리자 잠금 시간을 늘리는 간격 (잠금은 10분) */
const KEEP_ALIVE_EVERY_MS = 30_000

/**
 * 관리자 잠금 문 — 들어올 때 잠금을 확인하고, 손대는 동안 잠금 시간을 늘리고, 떠날 때 잠근다.
 * 점검 화면 본체(D01Body)는 들어와도 된다고 확인된 뒤에야 뜬다 (마이크 · 카메라를 먼저 열지 않게).
 */
export function D01HardwareCheck(): ReactNode {
  const goto = useSession((s) => s.goto)
  const [allowed, setAllowed] = useState(false)

  // 들어올 때 — 설치판은 비밀번호를 맞힌 뒤여야 한다. 아니면 비밀번호 창(D-02)으로
  useEffect(() => {
    let cancelled = false
    window.api.admin.keepAlive().then(
      (s) => {
        if (cancelled) return
        if (s.required && !s.unlocked) goto('D-02')
        else setAllowed(true)
      },
      () => {
        if (!cancelled) goto('D-02')
      },
    )
    return () => {
      cancelled = true
    }
  }, [goto])

  // 떠날 때 — 관리자 화면(D-02)으로 돌아가는 게 아니면 잠근다. store/session.ts가 화면이 바뀔 때 건다

  // 손대지 않으면 대기 화면으로 · 손대는 동안은 잠금 시간을 늘린다
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastKeepAlive = useRef(Date.now())
  const poke = useCallback((): void => {
    if (idleTimer.current) clearTimeout(idleTimer.current)
    idleTimer.current = setTimeout(() => goto('P-00'), IDLE_MS)
    const now = Date.now()
    if (now - lastKeepAlive.current >= KEEP_ALIVE_EVERY_MS) {
      lastKeepAlive.current = now
      void window.api.admin.keepAlive().catch(() => undefined)
    }
  }, [goto])
  // 손댄 것 = 누르기 · 키 · 휠(스크롤). 창 전체에서 캡처 단계로 받는다 — 안쪽 패널이 이벤트를 멈춰도 친다.
  // ⚠️ 화면을 div로 감싸서 받지 않는다: .screen은 height 100%라 감싼 div에 높이가 없으면 스크롤이 안 된다 (2026-12-04)
  useEffect(() => {
    poke()
    const events = ['pointerdown', 'keydown', 'wheel'] as const
    for (const name of events) window.addEventListener(name, poke, { capture: true, passive: true })
    return () => {
      for (const name of events) window.removeEventListener(name, poke, { capture: true })
      if (idleTimer.current) clearTimeout(idleTimer.current)
    }
  }, [poke])

  if (!allowed) {
    return (
      <Screen id="D-01" note="직원용">
        <div className="hw">
          <p className="hint">관리자 잠금 확인 중…</p>
        </div>
      </Screen>
    )
  }

  return <D01Body />
}

function D01Body(): ReactNode {
  const goto = useSession((s) => s.goto)
  const { devices, log, permission, error: deviceError, requestPermission, refresh } = useDevices()
  const capture = useAudioCapture()

  const [env, setEnv] = useState<EnvInfo | null>(null)
  const [printers, setPrinters] = useState<PrinterInfo[]>([])
  const [paths, setPaths] = useState<SessionPaths | null>(null)

  // 카메라
  const videoRef = useRef<HTMLVideoElement>(null)
  const camStreamRef = useRef<MediaStream | null>(null)
  const [camId, setCamId] = useState('')
  const [preset, setPreset] = useState<ResolutionPreset>(RESOLUTION_PRESETS[0]!)
  const [camSettings, setCamSettings] = useState<MediaTrackSettings | null>(null)
  const [camError, setCamError] = useState<string | null>(null)

  // 마이크
  const [micId, setMicId] = useState('')
  const [dsp, setDsp] = useState<DspFlags>(DSP_OFF)
  const [recorded, setRecorded] = useState<Recorded[]>([])
  const [busy, setBusy] = useState<string | null>(null)

  // 분석 소요 시간 · IPC 확인 — 요청/응답을 그대로 보여준다 (⚠️ 관찰 결과 · 지연은 MOCK)
  const mockScenario = useSession((s) => s.mockScenario)
  const [ipcReq, setIpcReq] = useState<AnalysisInput | null>(null)
  const [ipcRes, setIpcRes] = useState<AnalysisOutput | null>(null)
  const [ipcErr, setIpcErr] = useState<string | null>(null)
  const [speakerResult, setSpeakerResult] = useState<string | null>(null)

  const cameras = devices.filter((d) => d.kind === 'videoinput')
  const mics = devices.filter((d) => d.kind === 'audioinput')
  const speakers = devices.filter((d) => d.kind === 'audiooutput')

  /** 프린터는 미디어 장치와 달리 꽂아도 이벤트가 안 와서 버튼으로 다시 읽는다 */
  const loadPrinters = useCallback(async () => {
    try {
      setPrinters(await window.api.system.listPrinters())
    } catch {
      setPrinters([])
    }
  }, [])

  useEffect(() => {
    void window.api.system.envInfo().then(setEnv)
    void loadPrinters()
  }, [loadPrinters])

  // 기본 장치 자동 선택 — 'Default -' / 'Communications -' 별칭은 피한다.
  // 그걸 골라두면 Windows 기본 장치가 바뀔 때 조용히 다른 마이크로 녹음된다.
  // 2026-12-11: 별칭 대신 **Windows 기본 장치와 같은 실제 장치**를 고른다 — 손님 녹음(P-05)이 Windows 기본 마이크를 쓰므로
  // 점검도 같은 마이크로 해야 한다. 예전엔 목록의 첫 실제 장치를 골라, 다른 키오스크에서 ATR 대신 본체 입력(High Definition Audio)으로 녹음됐다
  useEffect(() => {
    const pickReal = (list: typeof devices): string => {
      const real = list.filter((d) => d.present && !d.isPseudo)
      const def = list.find((d) => d.present && d.deviceId === 'default')
      const same =
        def &&
        (real.find((d) => d.groupId && d.groupId === def.groupId) ??
          real.find((d) => def.label.endsWith(d.label)))
      return same?.deviceId ?? real[0]?.deviceId ?? list.find((d) => d.present)?.deviceId ?? ''
    }
    if (!camId && cameras.length) setCamId(pickReal(cameras))
    if (!micId && mics.length) setMicId(pickReal(mics))
  }, [cameras, mics, camId, micId, devices])

  const stopCamera = useCallback(() => {
    camStreamRef.current?.getTracks().forEach((t) => t.stop())
    camStreamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setCamSettings(null)
  }, [])

  useEffect(() => stopCamera, [stopCamera])

  const startCamera = useCallback(async () => {
    setCamError(null)
    stopCamera()
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          ...(camId ? { deviceId: { exact: camId } } : {}),
          // ideal — 카메라가 못 맞추면 조용히 낮은 값으로 떨어진다.
          // 그래서 아래에서 "실제 적용값"을 반드시 확인한다.
          width: { ideal: preset.width },
          height: { ideal: preset.height },
        },
      })
      camStreamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }
      setCamSettings(stream.getVideoTracks()[0]!.getSettings())
    } catch (e) {
      setCamError((e as Error).message)
    }
  }, [camId, preset, stopCamera])

  async function ensureSession(): Promise<SessionPaths> {
    if (paths) return paths
    const p = await window.api.session.begin('dev')
    setPaths(p)
    return p
  }

  async function toggleRecord(): Promise<void> {
    if (capture.recording) {
      setBusy('저장 중…')
      try {
        const result = await capture.stop()
        if (!result || result.pcm.length === 0) return

        const p = await ensureSession()
        const saved = await window.api.recording.saveWav({
          sessionId: p.sessionId,
          lineIndex: recorded.length,
          jobId: 'police', // D-01은 직업과 무관 — 파일명 자리만 채운다
          pcm: result.pcm.buffer as ArrayBuffer,
          sampleRate: result.sampleRate,
          dsp,
        })
        setRecorded((r) => [
          ...r,
          {
            path: saved.path,
            bytes: saved.bytes,
            durationSec: result.durationSec,
            dsp,
            sourceRate: result.sampleRate,
            quality: saved.quality,
          },
        ])
      } finally {
        setBusy(null)
      }
    } else {
      // ⚠️ 녹음 시작 전 모든 출력 정지 (CLAUDE.md 금지사항 6)
      stopAll()
      setSpeakerResult(null)
      await ensureSession()
      await capture.start(micId || undefined, dsp)
    }
  }

  async function onSpeakerTest(): Promise<void> {
    if (capture.recording) return
    const kind = await playSpeakerTest()
    setSpeakerResult(
      kind === 'file'
        ? 'speaker-test.mp3 재생'
        : '파일 없음 → 440Hz 사인파로 대체 (public/audio/README.md 참조)',
    )
  }

  /**
   * 녹음한 WAV로 analysis.run IPC를 실제 호출하고 응답(소요 시간 포함)을 그대로 표시한다.
   * MOCK: main/mock/analysis.ts — 진폭 · 무음 · 음도는 실측, 관찰 결과와 지연은 가짜다.
   *       파이썬 분석 프로그램이 붙으면 같은 요청으로 실제 소요 시간을 잰다 (SPEC T-15).
   */
  async function onIpcCheck(): Promise<void> {
    if (!paths || recorded.length === 0) return
    // 녹음한 WAV를 순서대로 문장 1 · 2에 붙인다 (WAV가 하나면 문장 1만 · 셋째부터는 쓰지 않는다)
    const turns = scenarioFor(CHECK_JOB, CHECK_AGE).turns
    const speech: SpeechLine[] = recorded.slice(0, turns.length).map((r, i) => {
      const text = turns[i]!.line.text
      return { line: text, parts: [{ text, wav: r.path, retried: false }] }
    })
    const req: AnalysisInput = {
      sessionId: paths.sessionId,
      ageGroup: CHECK_AGE,
      job: CHECK_JOB,
      speech,
      scenario: mockScenario,
    }
    setIpcReq(req)
    setIpcRes(null)
    setIpcErr(null)
    setBusy('analysis.run 호출 중…')
    try {
      setIpcRes(await window.api.analysis.run(req))
    } catch (e) {
      setIpcErr((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  async function onPlaySaved(path: string): Promise<void> {
    if (capture.recording) return
    setBusy('재생 중…')
    try {
      await playSavedWav(path)
    } catch (e) {
      setBusy(null)
      alert(`재생 실패: ${(e as Error).message}`)
    } finally {
      setBusy(null)
    }
  }

  const applied = camSettings
  const meets300dpi = applied?.height ? applied.height >= CUT.height : false

  /** 받아쓰기 점검 패널에 넘기는 녹음 경로 — 녹음이 늘 때만 새 배열이 된다 */
  const recordedPaths = useMemo(() => recorded.map((r) => r.path), [recorded])
  /** analysis.run에 붙는 녹음 수 — 타깃 문장이 2개라 앞의 2건까지 */
  const ipcCheckCount = Math.min(recorded.length, 2)

  return (
    <Screen id="D-01" note="직원용 · 관리자 화면 안">
      <div className="hw">
        <div className="row" style={{ justifyContent: 'flex-start' }}>
          <button className="btn btn--sm" onClick={() => goto('D-02')}>
            ← 관리자 화면으로
          </button>
        </div>
        {/* 설정 파일 경고 (2026-12-02 · PAGE_SPEC D-01) — 설치판에서 kiosk.config.json · serverUrl이 없으면 메일이 안 나가는데
            조용히 kiosk1 · 전송 실패로 돈다 (2026-12-03 — 예전: 가짜 서버). 2번 기계에 파일을 빠뜨려도 바로 보이게 맨 위에 크게 */}
        {env && env.config.problems.length > 0 && (
          <section className="panel" role="alert" style={{ background: '#b9770e', color: '#fff', fontSize: 20, lineHeight: 1.5 }}>
            <strong>⚠️ 설정 파일을 고쳐 주세요</strong> ({env.config.path})
            {env.config.problems.map((problem) => (
              <div key={problem}>· {problem}</div>
            ))}
          </section>
        )}
        {env?.packaged && (!env.config.found || !env.config.serverUrl) && (
          <section
            className="panel"
            role="alert"
            style={{ background: '#c0392b', color: '#fff', fontSize: 26, fontWeight: 700, lineHeight: 1.4 }}
          >
            ⚠️ 설정 파일 없음 — 리포트 메일이 나가지 않아요 ({env.config.kioskId} · 가짜 서버로 동작 중)
            <div style={{ fontSize: 18, fontWeight: 400 }}>
              {env.config.found
                ? '서버 주소(serverUrl)가 비어 있어요'
                : `파일이 없어요. 찾아본 곳: ${env.config.searched.join(' · ')}`}{' '}
              — kioskId · serverUrl · adminPassword를 넣어 주세요. 이대로면 리포트는 보내지 않고 기기에 남겨 두었다가, 설정을
              고친 뒤 다시 보내요 (보관 일수 안에서)
            </div>
          </section>
        )}

        {/* ── 1. 장치 ─────────────────────────────── */}
        <section className="panel">
          <div className="panel__head">
            <strong>① 장치 목록</strong>
            <span className="tag">{permission === 'granted' ? '권한 있음' : '권한 필요'}</span>
          </div>

          <div className="row" style={{ justifyContent: 'flex-start' }}>
            <button
              className="btn btn--sm btn--primary"
              onClick={() => {
                void requestPermission()
                void loadPrinters()
              }}
            >
              권한 요청 + 새로고침
            </button>
            <button
              className="btn btn--sm"
              onClick={() => {
                void refresh()
                void loadPrinters()
              }}
            >
              다시 조회
            </button>
          </div>

          {deviceError && <p className="err">{deviceError}</p>}

          <table className="tbl tbl--devices">
            <thead>
              <tr>
                <th>종류</th>
                <th>이름</th>
                <th>deviceId / 포트</th>
                <th>상태</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => (
                <tr key={`${d.kind}:${d.deviceId}`} data-off={!d.present}>
                  <td>
                    {d.kind === 'videoinput' ? '카메라' : d.kind === 'audioinput' ? '마이크' : '스피커'}
                  </td>
                  <td>
                    {d.label}
                    {d.isPseudo && <span className="tag" style={{ marginLeft: 8 }}>Windows 별칭</span>}
                  </td>
                  <td className="mono">{d.deviceId.slice(0, 16)}…</td>
                  <td>
                    {!d.present ? '분리됨' : d.returnedSameId ? '재연결 · id 유지 ✅' : '연결됨'}
                  </td>
                </tr>
              ))}
              {devices.length === 0 && (
                <tr>
                  <td colSpan={4}>장치 없음 — [권한 요청]을 눌러주세요</td>
                </tr>
              )}
              {printers.map((p) => (
                <tr
                  key={`printer-${p.name}`}
                  style={p.connection === 'virtual' ? { opacity: 0.5 } : undefined}
                >
                  <td>프린터</td>
                  <td>
                    {p.displayName}
                    {p.isDefault && (
                      <span className="tag" style={{ marginLeft: 8 }}>
                        기본
                      </span>
                    )}
                  </td>
                  <td className="mono" title={p.port}>
                    {!p.port ? '—' : p.port.length > 18 ? `${p.port.slice(0, 16)}…` : p.port}
                  </td>
                  <td>
                    {PRINTER_CONNECTION_LABEL[p.connection]}
                    {p.offline && <span style={{ color: 'var(--c-danger)' }}> · 오프라인</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className="hint">
            ⑥ 확인법: 웹캠/마이크 USB를 <b>다른 포트에 다시 꽂고</b> 위 표에서 deviceId가 그대로인지
            본다. 아래 로그에 자동 기록된다.
          </p>

          <ul className="log">
            {log.map((l, i) => (
              <li key={i}>
                <span className="mono">{l.at}</span> {l.message}
              </li>
            ))}
          </ul>
        </section>

        {/* ── 2. 카메라 ───────────────────────────── */}
        <section className="panel">
          <div className="panel__head">
            <strong>② 카메라 프리뷰 · 실제 적용 해상도</strong>
          </div>

          <div className="row" style={{ justifyContent: 'flex-start' }}>
            <select className="sel" value={camId} onChange={(e) => setCamId(e.target.value)}>
              {cameras.map((c) => (
                <option key={c.deviceId} value={c.deviceId} disabled={!c.present}>
                  {c.label}
                </option>
              ))}
              {cameras.length === 0 && <option value="">카메라 없음</option>}
            </select>

            {RESOLUTION_PRESETS.map((p) => (
              <button
                key={p.id}
                className={`btn btn--sm ${preset.id === p.id ? 'btn--primary' : ''}`}
                onClick={() => setPreset(p)}
              >
                {p.label}
              </button>
            ))}

            <button className="btn btn--sm" onClick={() => void startCamera()}>
              프리뷰 시작
            </button>
            <button className="btn btn--sm btn--ghost" onClick={stopCamera}>
              정지
            </button>
          </div>

          {camError && <p className="err">{camError}</p>}

          <div className="cam">
            <video ref={videoRef} muted playsInline className="cam__video cam__video--mirror" />
            <dl className="kv">
              <dt>요청</dt>
              <dd>
                {preset.width}×{preset.height}
              </dd>
              <dt>실제 적용</dt>
              <dd>
                {applied
                  ? `${applied.width}×${applied.height} @ ${Math.round(applied.frameRate ?? 0)}fps`
                  : '—'}
              </dd>
              <dt>일치 여부</dt>
              <dd>
                {applied
                  ? applied.width === preset.width && applied.height === preset.height
                    ? '요청대로 적용됨'
                    : '⚠️ 카메라가 못 맞춰 낮은 값으로 떨어짐'
                  : '—'}
              </dd>
              <dt>인쇄 300dpi</dt>
              <dd>
                {applied
                  ? meets300dpi
                    ? `충족 (사진 칸 1개 세로 ${CUT.height}px 필요 · 칸 좌표는 임시값)`
                    : `⚠️ 부족 — 사진 칸 1개에 세로 ${CUT.height}px 필요한데 ${applied.height}px (칸 좌표는 임시값)`
                  : '—'}
              </dd>
            </dl>
          </div>
        </section>

        <CameraHostPanel ensureSession={ensureSession} />

        {/* ── 3·4. 마이크 ─────────────────────────── */}
        <section className="panel">
          <div className="panel__head">
            <strong>③④ 마이크 · 레벨 미터 · DSP</strong>
          </div>

          <div className="row" style={{ justifyContent: 'flex-start' }}>
            <select
              className="sel"
              value={micId}
              onChange={(e) => setMicId(e.target.value)}
              disabled={capture.recording}
            >
              {mics.map((m) => (
                <option key={m.deviceId} value={m.deviceId} disabled={!m.present}>
                  {m.isPseudo ? `⚠ ${m.label}` : m.label}
                </option>
              ))}
              {mics.length === 0 && <option value="">마이크 없음</option>}
            </select>
          </div>

          <div className="row" style={{ justifyContent: 'flex-start' }}>
            {(
              [
                ['noiseSuppression', '잡음제거'],
                ['echoCancellation', '에코제거'],
                ['autoGainControl', '자동음량'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className={`chk ${dsp[key] ? 'chk--on' : ''}`}>
                <input
                  type="checkbox"
                  checked={dsp[key]}
                  disabled={capture.recording}
                  onChange={(e) => setDsp((d) => ({ ...d, [key]: e.target.checked }))}
                />
                {label} {dsp[key] ? 'ON' : 'off'}
              </label>
            ))}
            <button className="btn btn--sm btn--ghost" onClick={() => setDsp(DSP_OFF)}>
              전부 off로
            </button>
          </div>

          <p className="hint">
            ⚠️ 본 플로우(P-05)는 <b>항상 전부 off</b>다 (CLAUDE.md 금지사항 5). 여기서만 켜서
            비교한다 — 같은 말을 off/on 두 번 녹음해 파일을 비교하면 ㅅ·ㅆ가 어떻게 깎이는지 보인다.
          </p>

          <div className="meter">
            <div className="meter__fill" style={{ width: `${capture.level * 100}%` }} />
          </div>

          <div className="row" style={{ justifyContent: 'flex-start' }}>
            <button
              className={`btn ${capture.recording ? 'btn--danger' : 'btn--primary'}`}
              onClick={() => void toggleRecord()}
              disabled={!!busy}
            >
              {capture.recording ? `■ 정지 (${capture.elapsedSec.toFixed(1)}s)` : '● 녹음'}
            </button>
            {busy && <span className="hint">{busy}</span>}
          </div>

          {capture.error && <p className="err">{capture.error}</p>}

          {capture.settings && (
            <dl className="kv">
              <dt>실제 적용 DSP</dt>
              <dd>
                잡음제거 {String(capture.settings.noiseSuppression ?? '—')} · 에코제거{' '}
                {String(capture.settings.echoCancellation ?? '—')} · 자동음량{' '}
                {String(capture.settings.autoGainControl ?? '—')}
              </dd>
              <dt>채널 / 샘플레이트</dt>
              <dd>
                {capture.settings.channelCount ?? '—'}ch / {capture.settings.sampleRate ?? '—'}Hz
                {' → 저장은 16000Hz 모노로 변환'}
              </dd>
            </dl>
          )}
        </section>

        {/* ── 목소리 크기 재기 — P-05 연습(크게 / 작게 / 무음) 기준 맞추기 ── */}
        <VoiceLevelPanel disabled={!!busy || capture.recording} />

        {/* ── 녹음 결과 ───────────────────────────── */}
        <section className="panel">
          <div className="panel__head">
            <strong>채집한 WAV ({recorded.length})</strong>
            {paths && (
              <button
                className="btn btn--sm btn--ghost"
                onClick={() => void window.api.system.revealPath(paths.audioDir)}
              >
                폴더 열기
              </button>
            )}
          </div>

          <table className="tbl">
            <thead>
              <tr>
                <th>파일</th>
                <th>길이</th>
                <th>진폭(RMS)</th>
                <th>피크</th>
                <th>무음</th>
                <th>음도</th>
                <th>녹음 상태</th>
                <th>DSP</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {recorded.map((r) => (
                <tr key={r.path} style={r.quality && !r.quality.usable ? { opacity: 0.55 } : undefined}>
                  <td className="mono">{r.path.split(/[\\/]/).pop()}</td>
                  <td>{r.durationSec.toFixed(1)}s</td>
                  <td className="mono">{r.quality?.amplitudeRms.toFixed(2) ?? '—'}</td>
                  <td className="mono">{r.quality?.peak.toFixed(2) ?? '—'}</td>
                  <td className="mono">
                    {r.quality ? `${Math.round(r.quality.silenceRatio * 100)}%` : '—'}
                  </td>
                  <td>{r.quality?.pitchSummary ?? '—'}</td>
                  <td>{r.quality ? (r.quality.usable ? '쓸 수 있음' : '⚠ 다시 녹음') : '—'}</td>
                  <td>
                    {r.dsp.noiseSuppression || r.dsp.echoCancellation || r.dsp.autoGainControl
                      ? 'ON'
                      : 'off'}
                  </td>
                  <td>
                    <button
                      className="btn btn--sm"
                      onClick={() => void onPlaySaved(r.path)}
                      disabled={!!busy || capture.recording}
                    >
                      ▶ 청음
                    </button>
                  </td>
                </tr>
              ))}
              {recorded.length === 0 && (
                <tr>
                  <td colSpan={9}>아직 없음</td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="hint">
            [▶ 청음]은 메모리가 아니라 <b>저장된 파일을 다시 읽어</b> 재생한다 — 16kHz 변환 결과가
            멀쩡한지 귀로 확인하는 것이 목적이다.
          </p>
        </section>

        {/* ── 받아쓰기 · 인식률 점검 (⚠️ 받아쓰기는 MOCK) ── */}
        <SttCheckPanel recordings={recordedPaths} disabled={!!busy || capture.recording} />

        {/* ── 분석 소요 시간 · IPC 확인 (⚠️ MOCK) ─── */}
        <section className="panel">
          <div className="panel__head">
            <strong>분석 소요 시간 · IPC 확인 (MOCK) — analysis.run</strong>
            <span className="tag">진폭 · 무음 · 음도 실측 · 관찰 결과 · 지연은 MOCK</span>
          </div>

          <div className="row" style={{ justifyContent: 'flex-start' }}>
            <button
              className="btn btn--sm btn--primary"
              onClick={() => void onIpcCheck()}
              disabled={!!busy || capture.recording || recorded.length === 0}
            >
              녹음 {ipcCheckCount}건으로 호출
            </button>
            {ipcRes && (
              <span className="hint">
                분석 소요 시간 <b>{ipcRes.elapsedMs.toLocaleString()}ms</b> (MOCK 지연 포함) ·
                speechFeatures {ipcRes.speechFeatures.length}건
              </span>
            )}
          </div>

          <p className="hint">
            녹음한 WAV를 순서대로 경찰 · 만 6세 이상 시나리오의 문장 1 · 2에 붙여 보낸다 (문장이 2개라
            앞의 2건까지). 관찰 결과는 DevBar의 MOCK 분석 시나리오를 따른다.
            <br />
            ⚠️ 실제 분석 시간(SPEC T-15)은 <b>파이썬 분석 프로그램이 붙은 뒤에</b> 이 버튼으로 잴 수
            있다 — 지금 보이는 시간은 가짜 지연이다. 영상 재생과 같이 돌 때 끊기는지도 그때 확인한다.
          </p>

          {ipcErr && <p className="err">{ipcErr}</p>}

          {ipcReq && (
            <div className="cam" style={{ alignItems: 'stretch' }}>
              <pre className="ipc-json">
                {'// 요청 → window.api.analysis.run\n'}
                {JSON.stringify(ipcReq, null, 2)}
              </pre>
              <pre className="ipc-json">
                {'// 응답 ← AnalysisOutput\n'}
                {ipcRes ? JSON.stringify(ipcRes, null, 2) : '(대기 중…)'}
              </pre>
            </div>
          )}
        </section>

        {/* ── 5. 스피커 · 환경 ────────────────────── */}
        <section className="panel">
          <div className="panel__head">
            <strong>⑤ 스피커 · 환경</strong>
          </div>

          <div className="row" style={{ justifyContent: 'flex-start' }}>
            <button
              className="btn btn--sm"
              onClick={() => void onSpeakerTest()}
              disabled={capture.recording}
            >
              🔊 테스트음 재생
            </button>
            <button
              className="btn btn--sm btn--ghost"
              onClick={() => {
                stopAll()
                setSpeakerResult(null)
              }}
            >
              ■ 정지
            </button>
            {speakerResult && <span className="hint">{speakerResult}</span>}
          </div>

          <dl className="kv">
            <dt>출력 장치</dt>
            <dd>
              {speakers.filter((s) => s.present).map((s) => s.label).join(', ') || '—'}
            </dd>
            <dt>Electron / Chromium</dt>
            <dd>
              {env?.electron ?? '…'} / {env?.chrome ?? '…'}
            </dd>
            <dt>세션 폴더</dt>
            <dd>{paths?.root ?? `${env?.dataRoot ?? '…'} (녹음 시 생성)`}</dd>
            <dt>프린터</dt>
            <dd>
              {printers.map((p) => `${p.displayName}${p.isDefault ? ' (기본)' : ''}`).join(', ') ||
                '연결된 프린터 없음'}
            </dd>
          </dl>
        </section>

        <PrintTestPanel printers={printers} ensureSession={ensureSession} />
        {env && !env.packaged && <ReportPdfPanel />}

        <div className="row">
          <button className="btn" onClick={() => goto('D-02')}>
            ← 관리자 화면으로
          </button>
          {/* 대기 화면으로 가면 관리자 잠금이 다시 걸린다 */}
          <button className="btn btn--primary" onClick={() => goto('P-00')}>
            대기 화면으로 (P-00)
          </button>
        </div>
      </div>
    </Screen>
  )
}
