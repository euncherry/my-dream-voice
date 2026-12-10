/**
 * report/ReportPreview.tsx — P-07 [분석 및 프린트] B모드 「리포트 미리보기」
 *
 * 근거: PAGE_SPEC "P-07 [분석 및 프린트]" ③ · SPEC §4-1(아이 화면) · T-16 · CLAUDE.md 금지사항 7
 *
 * 2026-12-09 사용자 시안 — 「왼쪽 라이브뷰 · 오른쪽 실제 pdf 내용 · 2번 밑부분부터 블러 · 자물쇠」:
 *   메일로 가는 PDF **1쪽과 같은 틀**(report.html · ReportPage의 머리 · ① · ②)을 iframe으로 작게 띄우고,
 *   ② 아래쪽(낱말 줄)부터 **테두리 없이 점점 짙어지는 흐림**이 ③ 빈 카드를 덮고, 그 위에 자물쇠 + 메일 문구를 얹는다.
 *   (같은 날 한때 흰 테두리 간유리 판 → 사용자 "테두리 빼고 자연스럽게 블러" · 자물쇠는 사용자가 준 3D 그림 assets/deco/lock.webp)
 *   「왜 이 소리를 살펴봤나요?」 메모는 미리보기에 없다 (PDF에만).
 *   (예전 2026-12-04: 글자만 모은 임시 미리보기 + 회색 막대 4개)
 *
 * ⚠️ 관찰 결과를 **받지 않는다** — iframe에 넘기는 것은 나이 · 직업 · 날짜뿐이다 (buildReportFront).
 *    흐림 밑의 ③은 글자 없는 빈 카드이고 칸 수 · 크기도 고정이다 — 흐림을 걷어도 결과는 없다.
 * iframe인 까닭: report.css가 문서 전체(html · body · .page · .card)에 걸리는 PDF용 CSS라 키오스크 화면에 섞지 않는다.
 */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { AgeGroup, JobId } from '@shared/types'
import lockArt from '../assets/deco/lock.webp'

/** report.html이 미리보기를 다 그리면 부모(P-07)에 보내는 알림 — 자리는 쪽 위에서 px (줄이지 않은 크기) */
export interface ReportPreviewReady {
  type: 'mdv-report-preview'
  /** ② 「왜 이 소리를 살펴봤나요?」 메모의 위끝 — 미리보기에는 메모가 없어 ③ 빈 카드의 위끝 */
  veilTop: number
  /** ② 소리 칸(ㄹ · ㅅ·ㅆ)의 아래끝 */
  tilesBottom: number
  /** 그린 내용의 아래끝 (③ 빈 카드까지) */
  height: number
}

/** A4 폭(210mm)을 화면 px로 — iframe 안의 쪽 폭 */
const PAGE_WIDTH = Math.round((210 / 25.4) * 96)

/**
 * 흐림 = 흐림 세기가 다른 겹 BLUR_LAYERS개가 조금씩 아래에서 시작해 RAMP px에 걸쳐 짙어진다 (테두리 없음 — 2026-12-09 사용자).
 * 흐림 시작 = ② 아래쪽 — 소리 칸 아래끝 40px 위(만 5 · 6세는 낱말 줄)와 ③ 빈 카드 150px 위 가운데 아래쪽 것,
 * 단 자물쇠 줄(LOCK_TOP)에 닿기 전에 다 짙어지게 LOCK_TOP - RAMP보다 아래로는 내려가지 않는다. 값은 p07.css와 같게.
 */
const RAMP = 110
const LOCK_TOP = 570
/** [흐림 px, 시작(흐림 시작에서 px), 다 짙어지는 곳(px)] — 약한 것부터 */
const BLUR_LAYERS: ReadonlyArray<readonly [number, number, number]> = [
  [1.5, 0, 34],
  [3, 14, 60],
  [6, 34, 88],
  [11, 56, RAMP],
]

export function ReportPreview({
  ageGroup,
  job,
  createdAt,
  width,
  lockText,
}: {
  ageGroup: AgeGroup
  job: JobId
  createdAt: string | undefined
  /** 미리보기 칸의 폭(px · 1920 도화지 기준) — 쪽을 이 폭에 맞춰 줄인다 */
  width: number
  /** 자물쇠 아래 문구 */
  lockText: ReactNode
}): ReactNode {
  const frame = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState<ReportPreviewReady | null>(null)
  // 회차 날짜는 처음 정한 것을 쓴다 — 다시 그릴 때마다 바뀌지 않게
  const [hash] = useState(
    () =>
      'preview=' +
      encodeURIComponent(JSON.stringify({ ageGroup, job, createdAt: createdAt ?? new Date().toISOString() })),
  )

  useEffect(() => {
    function onMessage(e: MessageEvent): void {
      if (e.source !== frame.current?.contentWindow) return
      const data = e.data as Partial<ReportPreviewReady> | null
      if (
        data?.type === 'mdv-report-preview' &&
        typeof data.veilTop === 'number' &&
        typeof data.tilesBottom === 'number' &&
        typeof data.height === 'number'
      ) {
        setReady(data as ReportPreviewReady)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  const scale = width / PAGE_WIDTH
  // 알림이 오기 전(또는 끝내 안 오면)에는 쪽은 숨기고 흐림 자리는 기본값 — 어느 쪽이든 쪽 안에 결과 글자는 없다
  const veilStart = ready
    ? Math.min(Math.max(ready.veilTop * scale - 150, ready.tilesBottom * scale - 40), LOCK_TOP - RAMP)
    : LOCK_TOP - RAMP

  return (
    <section
      className="p07-report"
      data-ready={ready ? 'true' : 'false'}
      aria-label="리포트 미리보기"
      style={{ '--p07-report-scale': scale, '--p07-veil-start': `${Math.round(veilStart)}px` } as CSSProperties}
    >
      <iframe
        ref={frame}
        className="p07-report__frame"
        src={`report.html#${hash}`}
        title="오늘의 목소리 리포트 미리보기"
        tabIndex={-1}
        style={{ width: PAGE_WIDTH, height: ready ? ready.height : 1123 }}
      />
      {BLUR_LAYERS.map(([blur, from, to]) => (
        <div
          key={blur}
          className="p07-report__blur"
          aria-hidden="true"
          style={{ '--b': `${blur}px`, '--from': `${from}px`, '--to': `${to}px` } as CSSProperties}
        />
      ))}
      <div className="p07-report__tint" aria-hidden="true" />
      <div className="p07-report__lock">
        <img className="p07-report__lock-icon" src={lockArt} alt="" aria-hidden="true" draggable={false} />
        <span className="p07-report__lock-bar" aria-hidden="true" />
        <p className="p07-report__lock-text">{lockText}</p>
      </div>
    </section>
  )
}

