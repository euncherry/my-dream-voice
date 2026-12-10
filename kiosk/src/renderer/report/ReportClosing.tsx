/**
 * report/ReportClosing.tsx — P-07 [분석 및 프린트] A모드 「마무리 장면」 (리포트 2쪽 끝 장면의 작은 판)
 *
 * 근거: 2026-12-09 사용자 "멋진 크리에이터가 되었어요 부분에 우리 보고서에 쓰는 마지막 영역을 작은 버전으로 · 직업별로"
 *   리포트와 같은 그림 · 같은 문장(shared/report.ts reportClosing)을 report.html#closing=<직업> iframe으로 띄워 칸 폭에 맞춰 줄인다.
 *   재료는 직업뿐 — 문장은 직업 칭찬이고 목소리 이야기가 없다 (A는 발화가 없다 · CLAUDE.md 금지사항 7).
 * iframe인 까닭: ReportPreview와 같다 — report.css는 문서 전체에 걸리는 PDF용 CSS라 키오스크 화면에 섞지 않는다.
 */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { JobId } from '@shared/types'

/** report.html이 장면을 다 그리면 부모(P-07)에 보내는 알림 — 장면 상자의 자리 · 크기(px · 줄이지 않은 크기) */
export interface ReportClosingReady {
  type: 'mdv-report-closing'
  left: number
  top: number
  width: number
  height: number
}

/** A4 폭(210mm) — iframe 안의 쪽 폭 */
const PAGE_WIDTH = Math.round((210 / 25.4) * 96)

export function ReportClosing({ job, width }: { job: JobId; width: number }): ReactNode {
  const frame = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState<ReportClosingReady | null>(null)

  useEffect(() => {
    setReady(null)
    function onMessage(e: MessageEvent): void {
      if (e.source !== frame.current?.contentWindow) return
      const d = e.data as Partial<ReportClosingReady> | null
      if (
        d?.type === 'mdv-report-closing' &&
        typeof d.left === 'number' &&
        typeof d.top === 'number' &&
        typeof d.width === 'number' &&
        typeof d.height === 'number'
      ) {
        setReady(d as ReportClosingReady)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [job])

  const scale = ready ? width / ready.width : 1
  return (
    <div
      className="p07-closing"
      data-ready={ready ? 'true' : 'false'}
      style={{ width, height: ready ? Math.round(ready.height * scale) : undefined } as CSSProperties}
    >
      <iframe
        ref={frame}
        className="p07-closing__frame"
        src={`report.html#closing=${encodeURIComponent(job)}`}
        title="오늘의 직업 마무리 장면"
        tabIndex={-1}
        aria-hidden="true"
        style={{
          width: PAGE_WIDTH,
          height: ready ? ready.top + ready.height : 400,
          transform: ready ? `translate(${-ready.left * scale}px, ${-ready.top * scale}px) scale(${scale})` : undefined,
        }}
      />
    </div>
  )
}
