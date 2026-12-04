/**
 * report/ReportPreview.tsx — P-07 [분석 및 프린트] B모드 「리포트 미리보기」
 *
 * 근거: PAGE_SPEC "P-07 [분석 및 프린트]" ③ · SPEC §4-1(아이 화면) · T-16 · CLAUDE.md 금지사항 7
 *
 * 메일로 가는 리포트와 **같은 문구**(shared/report.ts)의 **앞부분만** 보여 준다 (2026-12-04 확정).
 *   보이는 것   — 제목 · 헤더(연령 · 날짜 · 장소) · 오늘 참여한 직업 · 오늘 말한 문장 · 오늘 살펴본 소리와 낱말
 *   가리는 것   — 오늘의 관찰 결과부터 끝까지 ("왜 살펴봤나요"는 PDF에만 있다)
 *
 * ⚠️ 관찰 결과를 **받지 않는다** — 나이 · 직업 · 날짜만으로 그린다 (buildReportFront). 가린 자리에는 글자가 없는 회색 막대뿐이고,
 *    막대의 수 · 길이도 고정이다 (관찰 결과에 따라 모양이 달라지면 그것도 노출이다).
 *
 * ⚠️ 색 · 글꼴 · 배치는 임시 — 피그마 디자인이 오면 입힌다.
 */

import type { ReactNode } from 'react'
import { buildReportFront } from '@shared/report'
import type { AgeGroup, JobId, MarkedPart } from '@shared/types'
import '../styles/p07.css'

/** 가린 자리의 회색 막대 수 — 고정 (길이는 p07.css) */
const VEIL_BARS = 4

function Marked({ parts }: { parts: MarkedPart[] }): ReactNode {
  return parts.map((p, i) =>
    p.sound ? (
      <span key={i} className="p07-preview__mark">
        {p.text}
      </span>
    ) : (
      p.text
    ),
  )
}

export function ReportPreview({
  ageGroup,
  job,
  createdAt,
}: {
  ageGroup: AgeGroup
  job: JobId
  createdAt: string | undefined
}): ReactNode {
  const { title, subtitle, record, sounds } = buildReportFront({
    ageGroup,
    job,
    createdAt: createdAt ?? new Date().toISOString(),
  })

  return (
    <section className="p07-preview" aria-label="리포트 미리보기">
      <div className="p07-preview__top">
        <span className="p07-preview__badge">리포트 미리보기</span>
      </div>

      <h2 className="p07-preview__title">{title}</h2>
      <p className="p07-preview__header p07-preview__line">{subtitle}</p>

      <dl className="p07-preview__rows">
        <dt>{record.jobTitle}</dt>
        <dd>
          <span className="p07-preview__line">{record.jobLine}</span>
        </dd>
        <dt>{record.spokenTitle}</dt>
        <dd>
          {record.lines.map((line, i) => (
            <span key={i} className="p07-preview__line">
              “<Marked parts={line} />”
            </span>
          ))}
        </dd>
        <dt>{sounds.title}</dt>
        <dd>
          {sounds.items.map((item) => (
            <span key={item.sound} className="p07-preview__line">
              {item.name} —{' '}
              {item.words.map((word, i) => (
                <span key={i}>
                  {i > 0 && ', '}
                  <Marked parts={word} />
                </span>
              ))}
            </span>
          ))}
        </dd>
      </dl>

      {/* 관찰 결과 자리 — 가린다. 막대는 빈 요소이고, 리포트 글자는 들어 있지 않다 */}
      <div className="p07-preview__veil">
        {Array.from({ length: VEIL_BARS }, (_, i) => (
          <span key={i} className="p07-preview__bar" aria-hidden="true" />
        ))}
        <strong className="p07-preview__veil-label">관찰 결과는 리포트에서</strong>
      </div>
    </section>
  )
}
