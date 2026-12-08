/**
 * report/copy.ts — A모드 P-07 아이 화면의 한 줄 긍정 문구
 *
 * 보호자 리포트의 문구는 여기가 아니라 shared/report.ts다 (2026-12-04).
 */

import { jobLabel } from '@shared/jobs'
import type { JobId } from '@shared/types'

// ────────────────────────────────────────────────────────────
// 아이 화면 긍정 문구 (P-07)
// ────────────────────────────────────────────────────────────

/** 받침이 있으면 '이', 없으면 '가' */
function subjectParticle(word: string): string {
  const last = word.charCodeAt(word.length - 1)
  if (last < 0xac00 || last > 0xd7a3) return '이(가)'
  return (last - 0xac00) % 28 === 0 ? '가' : '이'
}

export interface PositiveMessage {
  text: string
  /** spec = SPEC.md에 적힌 예시 문구 · placeholder = 같은 꼴로 임시로 만든 문구 */
  source: 'spec' | 'placeholder'
}

/**
 * 한 줄 긍정 문구 (A모드). ⚠️ 문구 세트는 미확정이다 (PAGE_SPEC P-07 미결) — 화면에 PLACEHOLDER 표시를 같이 둔다.
 * 발화가 없으므로 **목소리를 칭찬하지 않는다** — 고른 직업 · 사진만 (CLAUDE.md 금지사항 7)
 */
export function positiveMessageFor(job: JobId): PositiveMessage {
  if (job === 'police') {
    // SPEC §4-1 예시 문구
    return { text: '멋진 경찰관이 되었어요!', source: 'spec' }
  }
  const label = jobLabel(job)
  return { text: `멋진 ${label}${subjectParticle(label)} 되었어요!`, source: 'placeholder' }
}
