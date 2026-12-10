/**
 * P-07 [분석 및 프린트] 🆕 — 촬영 다음 한 페이지 (A모드는 프린트만)
 *
 * 근거: PAGE_SPEC "P-07 [분석 및 프린트]" · "M-02" · "M-03" / SPEC §2(진행 순서) · §4-1(아이 화면) · §6-1 · §6-2 / V2_PLAN §3
 * 구성 스케치: docs/user-flow/wf/p07-result-a.svg · p07-result-b-analyzing.svg · p07-result-b.svg
 * (v1의 P-07[분석 중] · P-08[결과] · P-09[인쇄] · P-10[QR 제공]을 한 화면으로 합쳤다. QR은 없다)
 *
 * 화면 구성 (2026-12-09 사용자 시안 「사진이 나왔어요!」 — 하늘 배경 · 제목 · 흰 카드 · 아래 안내)
 *   제목 — 지금 하는 일(목소리를 살펴보고 / 사진을 뽑고 있어요) → 끝나면 "사진이 나왔어요!"
 *   흰 카드 왼쪽  ② 촬영 장면 영상 — 도착 즉시 반복 재생 (거울처럼 좌우 반전 · 소리 없음)
 *   흰 카드 오른쪽 ③ A: SD 캐릭터 + 한 줄 긍정 문구 (직업 · 사진 칭찬 — 목소리 칭찬 금지)
 *                    → 2026-12-10: B도 A와 같은 칸(프린터 + 네컷 + 직업 마무리 판) — 분석 중 우주인 · 리포트 미리보기를 보여 주지 않는다.
 *                      인쇄를 시작해야 네컷이 내려온다. 하루 한도로 메일만 보내는 B만 예전대로 우주인 → 리포트 미리보기
 *                    B: 분석 중 연출 → 분석이 끝나면 리포트 미리보기 = PDF 1쪽과 같은 틀(머리 · ① · ②)
 *                       ② 아래쪽부터 흐리게 덮고 자물쇠 + ④ 메일 안내 (report/ReportPreview.tsx — 관찰 결과는 아예 넘기지 않는다)
 *   아래          ⑤ 사진 나오는 곳 안내(↓) + ① 진행도 → 끝나면 M-03 카운트다운 (4초 뒤 "N초 뒤 처음 화면으로 돌아가요" — screens/M03Done.tsx)
 *   [뒤로] 없음
 *
 * 동작 — 한 세션에 한 번만 돈다 (runPipeline)
 *   A: 도착하자마자 인쇄
 *   B: 분석 → (성공) 서버 전송을 뒤에서 시작(메인이 리포트 PDF를 만들어 보낸다) → 인쇄
 *            (실패) 인쇄를 시작하고 그동안 한 번 더 분석 (2026-12-04) — 되면 미리보기 · 전송, 또 안 되면 미리보기 · 전송 없이 끝낸다.
 *                   M-02를 띄우지 않는다
 *   하루 인쇄 한도 (2026-12-08 · SPEC 12-08): 시작할 때 오늘 손님 네컷 인쇄가 한도에 닿았으면 B는 인쇄하지 않는다
 *            (photoByMail · print.status = 'skipped' — 네컷은 원래대로 서버로 가서 메일에 붙는다).
 *            분석이 두 번 다 실패하면 메일이 안 나가므로 한도를 넘겨도 인쇄한다. 전송만 실패하면 인쇄하지 않는다(다시 보내기).
 *   인쇄 실패만 M-02[오류·폴백 안내]를 띄운다. [확인]으로 닫히면 완료로 넘어간다
 *   완료: 인쇄가 끝나고 (B) 분석 · 전송까지 끝나면(성공이든 실패든) M-03[완료 안내] — 2026-12-09부터 창이 아니라 이 화면 안
 *         — 먼저 띄우면 리포트 데이터가 나가기 전에 세션이 지워진다
 *
 * 진행 상태는 세션 스토어(session.analysis · reportSend · print)가 단일 소스이고, 화면은 그것을 그린다.
 *
 * ⚠️ 아이 화면에 관찰 결과 · 인식률 · 받아쓴 글자를 내보내지 않는다 (CLAUDE.md 금지사항 7).
 *    분석 실패 · 전송 실패도 화면에 쓰지 않는다 (아이가 할 수 있는 일이 없다 — SPEC §6-1).
 * ⚠️ 분석 · PDF · 인쇄 · 서버 통신 · 파일 읽기는 전부 메인(window.api)이 한다 (CLAUDE.md 금지사항 2).
 * 분석은 실제(main/analysis.ts — 사이드카)이고, 서버는 설치판이면 설정 파일의 진짜 서버 · 개발 실행이면 가짜 서버(mock)로 시작한다 (2026-12-03).
 * 🎨 2026-12-09 시안(끝난 모습 한 장)을 입혔다 — 진행 중 제목 · 분석 중 캐릭터 · 진행도 모양은 같은 꼴로 만든 것 (시안 없음).
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { narrate, narrateAfterCurrent } from '../audio/narration'
import { DevStrip, Placeholder, PlaceholderTag, Screen } from '../components/Screen'
import { Stage } from '../components/Stage'
import { ReportPreview } from '../report/ReportPreview'
import { ReportClosing } from '../report/ReportClosing'
import { DoneCountdown } from './M03Done'
import skyUrl from '../assets/bg/sky.webp'
import logoEnUrl from '../assets/brand/logo-en.png'
import cloudFrontUrl from '../assets/deco/cloud-front.webp'
import starYellowUrl from '../assets/deco/star-yellow.png'
import astronautThumbsUrl from '../assets/characters/astronaut-thumbsup.webp'
import printerArt from '../assets/deco/printer.webp'
import astronautMicUrl from '../assets/characters/astronaut-mic.webp'
import { useSession } from '../store/session'
import { PRINT_REQUEST_TIMEOUT_MS, PRINT_WAIT_MS } from '@shared/constants'
import { targetLinesFor } from '@shared/jobs'
import type { AgeGroup, JobId, ObservationResult, SendReportRequest, Session, SpeechLine } from '@shared/types'
import '../styles/p07.css'

/** M-02에 띄우는 인쇄 실패 문구 (v1 P-09와 같은 문구) */
const PRINT_FAIL_MESSAGE = '사진 출력이 조금 늦어지고 있어요. 옆의 직원에게 알려주세요!'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

// ────────────────────────────────────────────────────────────
// 파이프라인 — 분석 → (전송) → 인쇄. 한 세션에 한 번만 돈다
//
// 컴포넌트 밖에 둔다 — 언마운트로 취소하지 않는다(취소하면 종이는 나왔는데 상태가 안 남는다).
// 대신 세션이 도중에 바뀌면(개발용 화면 이동 등) 새 세션에는 아무것도 쓰지 않는다.
// ────────────────────────────────────────────────────────────

interface SessionWriter {
  /** 이 파이프라인이 시작한 세션이 아직 그대로인가 */
  alive: () => boolean
  patch: (partial: Partial<Session>) => void
}

function writerFor(sessionId: string): SessionWriter {
  const alive = (): boolean => useSession.getState().session.sessionId === sessionId
  return {
    alive,
    patch: (partial) => {
      if (alive()) useSession.getState().patch(partial)
    },
  }
}

/**
 * 프린터 고르기 — USB로 꽂혀 있는 것(DNP) 우선 → 없으면 OS 기본 프린터.
 *
 * 가상 프린터(PDF 저장 · XPS · 팩스)는 고르지 않는다 — 저장 창이 떠서 인쇄 요청이 끝나지 않는다.
 * 고른 프린터가 꺼져 있으면(오프라인) 보내지 않고 실패로 본다 — 큐에만 쌓였다가 프린터를 켤 때
 * 앞 손님들 사진이 한꺼번에 나오고, 화면에는 "사진이 나왔어요"가 떠 버린다.
 */
async function pickPrinterName(): Promise<string> {
  const printers = (await window.api.system.listPrinters()).filter((p) => p.connection !== 'virtual')
  const picked =
    printers.find((p) => p.connection === 'usb' && !p.offline) ??
    printers.find((p) => p.connection === 'usb') ??
    printers.find((p) => p.isDefault)
  if (!picked) throw new Error('쓸 수 있는 프린터를 찾지 못함 (가상 프린터 제외)')
  if (picked.offline) throw new Error(`프린터가 꺼져 있거나 연결이 끊김: ${picked.name}`)
  return picked.name
}

/** 인쇄 요청이 끝나지 않을 때(드라이버 대화창 · 멈춤) 실패로 넘긴다 */
function withPrintTimeout<T>(work: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`인쇄 요청 시간 초과 (${PRINT_REQUEST_TIMEOUT_MS / 1000}초)`)),
      PRINT_REQUEST_TIMEOUT_MS,
    )
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/**
 * 인쇄 — 실패하면 M-02를 띄운다 (분석 · 전송 실패와 달리 직원이 도울 수 있다).
 * 드라이버가 "다 나왔다"를 알려 주지 않아, 인쇄 요청 뒤 인쇄 시간(PRINT_WAIT_MS)만큼 기다린 뒤 끝난 것으로 본다.
 */
async function runPrint(
  w: SessionWriter,
  sessionId: string,
  composedPhoto: string | undefined,
): Promise<void> {
  w.patch({ print: { status: 'printing' } })
  try {
    if (!composedPhoto) throw new Error('합성된 네컷 사진이 없음 (session.composedPhoto)')

    if (useSession.getState().printMode === 'fake') {
      // MOCK: 가짜 인쇄 — 종이를 쓰지 않고 인쇄 시간만 흉내 낸다 (개발 실행 기본값 · 화면에 표시한다)
      await sleep(PRINT_WAIT_MS)
    } else {
      const [printerName, pdf] = await Promise.all([
        pickPrinterName(),
        window.api.photo.renderPdf({ sessionId, imagePath: composedPhoto }),
      ])
      // 그 사이 세션이 지워졌으면 인쇄하지 않는다
      if (!w.alive()) return
      const result = await withPrintTimeout(
        // customer — 하루 인쇄 수에 센다 (2026-12-08 · D-01 테스트 인쇄는 세지 않는다)
        window.api.print.silent({ pdfPath: pdf.path, printerName, customer: true }),
      )
      if (!result.ok) throw new Error(result.error ?? '인쇄 요청 실패')
      await sleep(PRINT_WAIT_MS)
    }

    w.patch({ print: { status: 'done' } })
  } catch (e) {
    if (!w.alive()) return
    // M-02를 먼저 띄우고 상태를 바꾼다 — "failed인데 M-02가 없다"는 곧 사용자가 [확인]으로 닫았다는 뜻이 된다
    narrate('m02-print')
    useSession.getState().setFallback({
      kind: 'print',
      message: PRINT_FAIL_MESSAGE,
      detail: (e as Error).message,
    })
    w.patch({ print: { status: 'failed' } })
  }
}

/**
 * 서버 전송 (B · 분석 성공 시) — 인쇄와 나란히 돈다. 기다리지 않는다.
 * 실패해도 화면에 아무것도 띄우지 않는다. 2026-12-02: 실패분은 메인이 result.json으로 하루 간격으로 다시 보낸다 (SPEC §6-1).
 * 네컷 이미지는 메인이 세션 폴더의 합성본을 직접 읽어 붙인다 — 여기서는 파일 경로를 넘기지 않는다.
 */
async function sendReport(w: SessionWriter, request: SendReportRequest | null): Promise<void> {
  if (!request) {
    // 보호자 연결 없이 들어온 경우(개발용 건너뛰기) — 보낼 곳이 없다
    w.patch({ reportSend: { status: 'failed' } })
    return
  }
  w.patch({ reportSend: { status: 'sending' } })
  try {
    // main/server.ts sendReport — 설치판은 설정 파일(kiosk.config.json)의 serverUrl로 보낸다 (없으면 실패로 남긴다 — 다시 보내기 대상).
    // 개발 실행은 가짜 서버(mock)로 가고, 개발용 띠의 서버 스위치를 켰을 때만 진짜 서버로 간다 (2026-12-03 · config.ts serverTarget)
    const result = await window.api.server.sendReport(request)
    w.patch({ reportSend: { status: result.ok ? 'sent' : 'failed' } })
  } catch {
    w.patch({ reportSend: { status: 'failed' } })
  }
}

interface Analyzed {
  observation: ObservationResult
  /** 분석이 P-05에서 빠진 받아쓰기를 다시 채운 결과 (2026-12-06 · main/analysis.ts) — 회차 기록에 남긴다 */
  speech: SpeechLine[]
}

/** B — 분석 한 번. 실패하면 null */
async function analyzeOnce(session: Session, sessionId: string, ageGroup: AgeGroup, job: JobId): Promise<Analyzed | null> {
  try {
    // main/analysis.ts — 사이드카 음소 판정 (scenario는 mock 전용 토글 — 실제 분석은 무시한다)
    const output = await window.api.analysis.run({
      sessionId,
      ageGroup,
      job,
      speech: session.speech ?? [],
      scenario: useSession.getState().mockScenario,
    })
    return { observation: output.observation, speech: output.speech ?? session.speech ?? [] }
  } catch {
    return null
  }
}

/** B — 분석이 끝난 뒤: 회차 기록을 남기고, 성공했으면 전송을 뒤에서 시작한다 */
async function finishAnalysis(
  w: SessionWriter,
  session: Session,
  sessionId: string,
  ageGroup: AgeGroup,
  job: JobId,
  analyzed: Analyzed | null,
): Promise<void> {
  if (!w.alive()) return
  const observation = analyzed?.observation ?? null
  const link = session.guardianLink
  const now = new Date()
  const createdAt = session.createdAt ?? now.toISOString()
  const common = {
    sessionId,
    createdAt,
    ageGroup,
    job,
    // P-05에서 남긴 타깃 문장. 없으면(개발용 건너뛰기) 시나리오 데이터의 문장
    lines: session.speech?.length ? session.speech.map((s) => s.line) : targetLinesFor(job, ageGroup),
    durationSeconds: Math.max(0, Math.round((now.getTime() - Date.parse(createdAt)) / 1000)),
  }
  // 2026-12-02 — 분석 결과를 회차 폴더 result.json에 남긴다 (기기 안에만 · 보관 일수까지 · 실패분 다시 보내기용).
  // 전송보다 먼저 — 전송 결과를 메인이 여기에 적고, 보낼 녹음도 여기서 고른다. 남기기가 실패해도 전송 · 인쇄는 그대로 간다
  await window.api.result
    .save({
      ...common,
      speech: analyzed?.speech ?? session.speech ?? [],
      analysis: observation ? 'done' : 'failed',
      ...(observation ? { observation } : {}),
      ...(link?.email ? { email: link.email } : {}),
    })
    .catch((e: unknown) => console.warn('[P-07] 분석 결과 남기기 실패', e))
  if (!w.alive()) return

  if (!observation) {
    w.patch({ analysis: { status: 'failed' } })
    return
  }
  w.patch({ analysis: { status: 'done' } })
  // ⚠️ 여기서 넘기는 것은 이 필드뿐이다 — 영상 · 받아쓰기 · cer · 파일 경로를 넣지 않는다 (CLAUDE.md 금지사항 4).
  //    네컷 · 리포트 PDF · 남긴 녹음은 메인이 직접 읽거나 만들어 붙인다
  void sendReport(w, link ? { ...common, sessionToken: link.sessionToken, email: link.email, observation } : null)
}

async function runPipeline(sessionId: string): Promise<void> {
  const { session } = useSession.getState()
  const { job, ageGroup } = session
  if (!job) return
  const w = writerFor(sessionId)

  // ── A: 도착하자마자 인쇄 ──
  if (session.mode !== 'B' || !ageGroup) {
    await runPrint(w, sessionId, session.composedPhoto)
    return
  }

  // ── B: 분석 → 전송(뒤에서) → 인쇄 ──
  // 하루 인쇄 한도에 닿았으면 사진은 메일로만 (2026-12-08). 보낼 이메일이 없으면(개발용 건너뛰기) 그냥 인쇄한다. 묻기가 실패하면 인쇄한다
  const daily = await window.api.print.daily().catch(() => null)
  if (!w.alive()) return
  const byMail = !!daily?.reached && !!session.guardianLink?.email
  w.patch({ analysis: { status: 'running' }, ...(byMail ? { photoByMail: true } : {}) })
  const first = await analyzeOnce(session, sessionId, ageGroup, job)
  if (!w.alive()) return
  if (first) {
    // 분석이 끝났다 — 메일 안내 뒤에 인쇄 안내 (하루 한도로 인쇄를 건너뛰면 메일 안내만)
    // 들어올 때의 "목소리를 살펴보고 있어요"가 아직 나오고 있으면 끊지 않고 끝난 뒤에 (2026-12-10 — 분석이 빨리 끝나면 잘렸다)
    narrateAfterCurrent(...(byMail ? ['p07-report-mail'] : ['p07-report-mail', 'p07-printing']))
    await finishAnalysis(w, session, sessionId, ageGroup, job, first)
    // 손님이 바뀌었으면(개발용 화면 이동 등) 인쇄하지 않는다
    if (!w.alive()) return
    if (byMail) w.patch({ print: { status: 'skipped' } })
    else await runPrint(w, sessionId, session.composedPhoto)
    return
  }
  if (byMail) {
    // 한도 — 인쇄하지 않고 한 번 더 분석. 또 안 되면 메일이 안 나가므로 한도를 넘겨도 인쇄한다 (2026-12-08)
    console.warn('[P-07] 분석 실패 — 하루 인쇄 한도라 인쇄 없이 한 번 더 분석한다')
    const again = await analyzeOnce(session, sessionId, ageGroup, job)
    await finishAnalysis(w, session, sessionId, ageGroup, job, again)
    if (!w.alive()) return
    if (again) {
      narrate('p07-report-mail')
      w.patch({ print: { status: 'skipped' } })
      return
    }
    console.warn('[P-07] 분석이 두 번 다 실패 — 메일이 안 나가 한도를 넘겨 인쇄한다')
    narrate('p07-printing')
    w.patch({ photoByMail: false })
    await runPrint(w, sessionId, session.composedPhoto)
    return
  }
  // 분석 실패 — 사진은 먼저 뽑고, 그동안 한 번 더 분석한다 (2026-12-04 사용자 확정)
  console.warn('[P-07] 분석 실패 — 인쇄하면서 한 번 더 분석한다')
  narrate('p07-printing')
  await Promise.all([
    runPrint(w, sessionId, session.composedPhoto),
    analyzeOnce(session, sessionId, ageGroup, job).then((again) =>
      finishAnalysis(w, session, sessionId, ageGroup, job, again),
    ),
  ])
}

// ────────────────────────────────────────────────────────────
// 화면 조각
// ────────────────────────────────────────────────────────────

type StepState = 'todo' | 'active' | 'done'

function Step({ state, label }: { state: StepState; label: string }): ReactNode {
  return (
    <li className="p07-step" data-state={state} aria-current={state === 'active' ? 'step' : undefined}>
      <span className="p07-step__mark" aria-hidden="true" />
      {label}
    </li>
  )
}

/**
 * ② 촬영 장면 영상 — 메인에서 바이트를 받아 Blob 주소로 반복 재생한다.
 * 기기 안에서만 쓰는 영상이다 (서버로 보내지 않는다 · 체험이 끝나면 삭제).
 */
function CaptureVideo({ path }: { path: string | undefined }): ReactNode {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!path) return
    let cancelled = false
    let objectUrl: string | null = null
    setFailed(false)

    window.api.video
      .read(path)
      .then((bytes) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: 'video/webm' }))
        setUrl(objectUrl)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })

    return () => {
      cancelled = true
      setUrl(null)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [path])

  if (!path || failed) {
    return (
      <div className="p07-video">
        <Placeholder label="촬영 장면 영상 없음" />
      </div>
    )
  }

  return (
    <div className="p07-video">
      {url && (
        <video
          className="p07-video__media"
          src={url}
          autoPlay
          loop
          muted
          playsInline
          disablePictureInPicture
          aria-label="촬영 장면 영상"
          // MediaRecorder가 만든 webm은 길이 정보가 없어 loop가 안 먹을 수 있다 — 끝나면 처음으로 돌려 다시 튼다
          onEnded={(e) => {
            const video = e.currentTarget
            video.currentTime = 0
            void video.play().catch(() => undefined)
          }}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  )
}

/** "나왔어요" 같은 한 낱말 밑에 깔리는 분홍 붓질 — P-03 · P-04 제목과 같은 그림 */
function TitleMark(): ReactNode {
  return (
    <svg className="p07-title__mark" viewBox="0 0 290 56" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d="M7 31C8 18 17 9 32 8L262 2c14-.5 23 6 23 17 0 13-9 24-22 25L150 45 44 52C20 53 6 45 7 31Z" />
    </svg>
  )
}

/** 제목 — em 낱말에 분홍 붓질 */
function Title({ before, em, after }: { before: string; em: string; after: string }): ReactNode {
  return (
    <h1 className="p07-title">
      {before}
      <span className="p07-title__em">
        <TitleMark />
        <span className="p07-title__text">{em}</span>
      </span>
      {after}
    </h1>
  )
}

/** 오른쪽 칸 — 캐릭터 + 말풍선 (A모드 · 분석 중 · 분석 실패) */
function Buddy({
  art,
  main,
  sub,
  tag,
  busy,
}: {
  art: string
  main?: string
  sub?: string
  /** 미확정 문구 표시 */
  tag?: string
  /** 점 세 개가 통통 — 기다리는 중 */
  busy?: boolean
}): ReactNode {
  return (
    <div className={main ? 'p07-buddy' : 'p07-buddy p07-buddy--solo'}>
      {main && (
        <div className="p07-bubble">
          <p className="p07-bubble__main">{main}</p>
          {sub && <p className="p07-bubble__sub">{sub}</p>}
          {busy && (
            <span className="p07-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          )}
          {tag && <PlaceholderTag label={tag} />}
        </div>
      )}
      <img className="p07-buddy__char" src={art} alt="" draggable={false} />
    </div>
  )
}

/**
 * A모드 오른쪽 칸 — 위: 프린터 입에서 네컷이 미끄러져 나온다 · 아래: 리포트 마지막 장면의 작은 판(직업별) (2026-12-09 사용자)
 *   (같은 날 한때 아래는 엄지 캐릭터 + 긍정 문구 말풍선 → 사용자 "보고서 마지막 영역을 작은 버전으로 · 직업별로")
 * 사진은 P-06이 만든 합성본(fourcut.png) — 인쇄되는 그 사진이다. 화면에만 띄우고 어디로도 보내지 않는다.
 * 뽑는 중에는 7초에 걸쳐 내려오고(실제 인쇄 약 8초), 다 뽑으면 반짝이 + 살짝 튀어 오른다.
 */
function PhotoOut({
  path,
  printed,
  job,
}: {
  path: string | undefined
  /** 다 뽑았다 (M-03 — 「사진이 나왔어요!」) */
  printed: boolean
  job: JobId
}): ReactNode {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!path) return
    let cancelled = false
    let objectUrl: string | null = null
    window.api.photo
      .read(path)
      .then((bytes) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }))
        setUrl(objectUrl)
      })
      .catch(() => undefined) // 못 읽으면 입구만 남긴다 — 인쇄는 그대로 간다
    return () => {
      cancelled = true
      setUrl(null)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [path])

  return (
    <div className="p07-snap" data-state={printed ? 'done' : 'printing'}>
      <div className="p07-snap__tray">
        {/* 프린터 — 사용자가 준 그림 (2026-12-09 · 아래 짙은 입에서 사진이 나온다 — 입 자리는 p07.css와 맞춘다) */}
        <img className="p07-printer" src={printerArt} alt="" aria-hidden="true" draggable={false} />
        <div className="p07-snap__window">
          {url && <img className="p07-snap__photo" src={url} alt="오늘 찍은 네컷 사진" draggable={false} />}
        </div>
        {printed && (
          <span className="p07-snap__sparkles" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
        )}
      </div>
      <div className="p07-snap__cheer">
        <ReportClosing job={job} width={CLOSING_WIDTH} />
      </div>
    </div>
  )
}

/** 아래 안내의 빨간 화살표 (시안) */
function DownArrow(): ReactNode {
  return (
    <svg className="p07-out__arrow" viewBox="0 0 100 104" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="p07-arrow-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff8a73" />
          <stop offset="1" stopColor="#f0482c" />
        </linearGradient>
      </defs>
      <path
        d="M34 8a8 8 0 0 1 8-8h16a8 8 0 0 1 8 8v38h18c7 0 10 8 5 13L56 96a8 8 0 0 1-12 0L11 59c-5-5-2-13 5-13h18z"
        fill="url(#p07-arrow-grad)"
      />
      <path d="M41 9h9v40h-9z" fill="#fff" opacity="0.35" />
    </svg>
  )
}

/** 메일 봉투 — 사진을 메일로 보낼 때 (하루 인쇄 한도) */
function MailIcon(): ReactNode {
  return (
    <svg className="p07-out__mail" viewBox="0 0 96 70" aria-hidden="true" focusable="false">
      <rect x="3" y="3" width="90" height="64" rx="12" fill="#fff" stroke="#bcd8f1" strokeWidth="4" />
      <path d="M8 10l40 30 40-30" fill="#4aa8ff" stroke="#2f8be8" strokeWidth="4" strokeLinejoin="round" />
    </svg>
  )
}

// ────────────────────────────────────────────────────────────
// 화면
// ────────────────────────────────────────────────────────────

/** 오른쪽 리포트 미리보기 칸의 폭 (1920 도화지 px) — p07.css .p07-side 폭과 같게 */
const REPORT_WIDTH = 700
/** A모드 마무리 장면 폭 — 오른쪽 칸(700)에서 양옆 여백 26씩 */
const CLOSING_WIDTH = 648

export function P07AnalyzePrint(): ReactNode {
  const session = useSession((s) => s.session)
  const fallback = useSession((s) => s.fallback)
  const doneOpen = useSession((s) => s.doneOpen)
  const printMode = useSession((s) => s.printMode)
  const mockScenario = useSession((s) => s.mockScenario)
  const openDone = useSession((s) => s.openDone)
  const goto = useSession((s) => s.goto)

  const { sessionId, job, ageGroup, analysis, reportSend, print } = session
  const isB = session.mode === 'B'
  /** DevBar로 건너뛰어 들어오면 비어 있을 수 있다 */
  const ready = !!sessionId && !!job && (!isB || !!ageGroup)

  // ── 파이프라인 시작 — 한 세션에 한 번만 ──
  // StrictMode에서 effect가 두 번 돌아도 분석 · 전송 · 인쇄가 두 번 일어나면 안 된다(종이가 두 장 나간다).
  //  · ref 가드: 같은 컴포넌트 인스턴스에서 유지된다
  //  · 스토어 확인: 이미 돌기 시작한 세션이면(화면을 나갔다 다시 들어온 경우) 다시 돌리지 않는다
  // cleanup에서 취소하지 않는다 — 스토어에 쓰는 것은 언마운트 뒤에도 안전하다.
  const startedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!ready || !sessionId) return
    if (startedFor.current === sessionId) return
    startedFor.current = sessionId
    const current = useSession.getState().session
    if (current.analysis || current.print) return
    // 화면 안내 — A: "멋진 ○○이 되었어요!"(뒤에 인쇄 안내가 이어진다) · B: "목소리를 살펴보고 있어요"
    // A: P-06의 "네 장을 다 찍었어요!"가 아직 나오고 있으면 끊지 않고 끝난 뒤에 말한다 (2026-12-10 사용자 "짤리거든? 안 짤리고 다 나오게")
    // B: P-06이 "네 장을 다 찍었어요!"를 말하지 않는다 — 바로 말한다 (같은 날 사용자 "B는 아예 재생 안 할게 · 바로 나오게")
    if (current.mode === 'B') narrate('p07-analyzing')
    else if (current.job) narrateAfterCurrent(`p07-a-${current.job}`, 'p07-printing')
    void runPipeline(sessionId)
  }, [ready, sessionId])

  // ── 완료 → M-03[완료 안내] (2026-12-09부터 이 화면 안 — 제목이 바뀌고 아래에 카운트다운) ──
  // 인쇄: 끝났고(done), 실패했으면 M-02가 [확인]으로 닫힌 뒤 — M-02와 M-03이 겹치지 않는다
  const printSettled =
    (print?.status === 'done' || print?.status === 'failed' || print?.status === 'skipped') && fallback === null
  // B: 분석이 끝났고(성공이든 실패든), 성공했으면 전송도 끝났다(성공이든 실패든)
  const reportSettled =
    !isB ||
    analysis?.status === 'failed' ||
    (analysis?.status === 'done' &&
      (reportSend?.status === 'sent' || reportSend?.status === 'failed'))
  const finished = ready && printSettled && reportSettled

  useEffect(() => {
    if (finished && !doneOpen) openDone()
  }, [finished, doneOpen, openDone])

  if (!ready || !job) {
    return (
      <Screen id="P-07" note="세션 정보 없음">
        <p className="screen__sub">
          세션 · 직업{isB ? ' · 연령' : ''} 정보가 없어 분석 및 프린트를 시작할 수 없습니다. P-00[대기]부터
          다시 진행해 주세요.
        </p>
        <DevStrip label="화면을 건너뛰어 들어온 경우">
          <button className="btn btn--sm" onClick={() => goto('P-00')}>
            P-00으로
          </button>
        </DevStrip>
      </Screen>
    )
  }

  const done = doneOpen
  // ① 진행도 — 지금 단계 강조 · 끝난 단계는 완료 표시
  // 분석이 실패해도 화면에는 실패라고 쓰지 않는다 — 끝난 단계로만 표시한다
  const analysisEnded = analysis?.status === 'done' || analysis?.status === 'failed'
  const analysisStep: StepState = analysisEnded ? 'done' : 'active'
  const printStep: StepState =
    print?.status === 'done' ? 'done' : print || !isB ? 'active' : 'todo'
  // 하루 인쇄 한도 — 인쇄 대신 메일 단계 (2026-12-08). 전송이 실패해도 실패라고 쓰지 않는다 (다시 보내기로 나중에 간다)
  const byMail = isB && session.photoByMail === true
  const mailEnded = reportSend?.status === 'sent' || reportSend?.status === 'failed'
  const mailStep: StepState = mailEnded ? 'done' : reportSend || analysis?.status === 'done' ? 'active' : 'todo'
  /** 보내기에 성공했으면 지난 일로 쓴다 — "메일로 보냈어요!" (2026-12-08 사용자). 실패면 "보내 드려요" 그대로 */
  const mailSent = reportSend?.status === 'sent'
  const printFailed = print?.status === 'failed'

  // 제목 — 지금 하는 일 → 끝나면 "사진이 나왔어요!" (2026-12-09 시안 · 진행 중 제목은 임시 문구 · 끝난 제목은 느낌표까지 분홍 붓질 — 같은 날 사용자)
  const title = done
    ? printFailed
      ? { before: '오늘 체험 ', em: '끝!', after: '' }
      : byMail
        ? mailSent
          ? { before: '메일로 ', em: '보냈어요!', after: '' }
          : { before: '사진은 메일로 ', em: '보내 드려요!', after: '' }
        : { before: '사진이 ', em: '나왔어요!', after: '' }
    : isB && !analysisEnded
      ? { before: '', em: '목소리', after: '를 살펴보고 있어요' }
      : byMail
        ? { before: '사진을 ', em: '메일', after: '로 보내고 있어요' }
        : { before: '사진을 ', em: '뽑고', after: ' 있어요' }

  // 아래 안내 — 사진 나오는 곳 (하루 한도면 메일 — 제목과 같은 말을 되풀이하지 않는다 · 끝난 뒤 두 줄은 예전 M-03 창의 아랫줄 · 임시 문구)
  const outText = byMail
    ? mailSent
      ? '보호자님 메일함을 확인해 주세요'
      : reportSend?.status === 'failed'
        ? '조금 늦게 도착할 수 있어요'
        : '오늘 사진은 보호자님 메일로 가요'
    : done
      ? '아래에서 사진을 가져가세요'
      : '사진은 아래에서 나와요'

  // 자물쇠 아래 문구 — 예전 ④ 메일 안내를 여기로 옮겼다 (2026-12-09)
  const lockText = byMail ? (
    mailSent ? (
      <>
        사진과 자세한 리포트를
        <br />
        보호자님 메일로 보냈어요
      </>
    ) : (
      <>
        사진과 자세한 리포트는
        <br />
        보호자님 메일로 보내 드려요
      </>
    )
  ) : (
    <>
      자세한 리포트는
      <br />
      보호자님 메일로 보내 드려요
    </>
  )

  return (
    <Screen id="P-07" designed>
      <div className="p07">
        <Stage background={skyUrl}>
          <img className="p07-logo" src={logoEnUrl} alt="MY DREAM VOICE" draggable={false} />
          <img className="p07-star" src={starYellowUrl} alt="" draggable={false} />
          <img className="p07-cloud p07-cloud--left" src={cloudFrontUrl} alt="" draggable={false} />
          <img className="p07-cloud p07-cloud--right" src={cloudFrontUrl} alt="" draggable={false} />

          <Title {...title} />

          {/* 흰 카드 — 왼쪽 촬영 장면 영상 · 오른쪽 리포트 미리보기(B) / 캐릭터 + 긍정 문구(A) */}
          <div className="p07-card">
            <CaptureVideo path={session.captureVideo} />

            <div className="p07-side">
              {!isB || !byMail ? (
                // A모드 — 위: 지금 뽑는 네컷 · 아래: 캐릭터 + 긍정 문구 (2026-12-09 사용자 "영역 2개로 · 위에는 나오는 사진")
                // 말하기가 없다. 목소리를 칭찬하지 않는다: 문구는 copy.ts가 주는 직업 · 사진 칭찬만 쓴다
                // B도 처음부터 끝까지 같은 모습 (2026-12-10 사용자 — 분석 중 우주인 · 리포트 미리보기를 빼고 "둘 다 프린트 되는 걸로").
                //   B는 분석이 먼저라, 인쇄를 시작하기 전(print 없음)에는 프린터만 두고 인쇄가 시작되면 네컷이 내려온다.
                //   하루 인쇄 한도로 사진을 메일로 보내는 B는 종이가 안 나오므로 예전대로 분석 중 우주인 → 리포트 미리보기
                <PhotoOut path={isB && !print ? undefined : session.composedPhoto} printed={done} job={job} />
              ) : analysis?.status === 'done' && ageGroup ? (
                <ReportPreview
                  ageGroup={ageGroup}
                  job={job}
                  createdAt={session.createdAt}
                  width={REPORT_WIDTH}
                  lockText={lockText}
                />
              ) : analysisEnded ? (
                // 분석 실패 — 미리보기 · 메일 안내 없이 캐릭터만 남긴다. 실패했다는 말을 화면에 쓰지 않는다 (2026-12-06)
                <Buddy art={astronautThumbsUrl} />
              ) : (
                <Buddy
                  art={astronautMicUrl}
                  main="리포트를 만들고 있어요"
                  sub="조금만 기다려 주세요"
                  tag="문구 미확정"
                  busy
                />
              )}
            </div>
          </div>

          {/* 아래 — 사진 나오는 곳 · 끝나면 카운트다운 */}
          <div className="p07-out" data-done={done ? 'true' : 'false'}>
            {printFailed && done ? (
              // TODO: 인쇄가 실패했을 때의 완료 문구는 문서에 없다 — 정해지면 넣는다
              <PlaceholderTag label="인쇄 실패 때 완료 문구 미확정" />
            ) : (
              <p className="p07-out__line">
                {byMail ? <MailIcon /> : <DownArrow />}
                <span className="p07-out__text">{outText}</span>
              </p>
            )}
            {done ? (
              <DoneCountdown className="p07-out__note" />
            ) : (
              <ol className="p07-progress" aria-label="진행도">
                {isB && <Step state={analysisStep} label={analysisEnded ? '분석 완료' : '분석 중'} />}
                {/* 진행 문구는 임시 (2026-12-08 메일 단계 포함) */}
                {byMail ? (
                  <Step state={mailStep} label={mailStep === 'done' ? '메일 보내기 완료' : '메일 보내는 중'} />
                ) : (
                  <Step state={printStep} label={printStep === 'done' ? '프린트 완료' : '프린트 중'} />
                )}
              </ol>
            )}
          </div>

          <div className="p07-dev">
            <DevStrip label="P-07 진행 상태">
              <span>분석 {isB ? (analysis?.status ?? '—') : '없음(A)'}</span>
              <span>전송 {isB ? (reportSend?.status ?? '—') : '없음(A)'}</span>
              <span>
                인쇄 {print?.status ?? '—'} ({printMode === 'fake' ? '가짜' : '실제'}){byMail ? ' · 하루 한도 — 사진은 메일로' : ''}
              </span>
              {isB && <span>MOCK 시나리오 {mockScenario}</span>}
              {done && <span>M-03 완료</span>}
            </DevStrip>
          </div>
        </Stage>
      </div>
    </Screen>
  )
}
