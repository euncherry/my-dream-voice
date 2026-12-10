/**
 * M-03 [완료 안내] — P-07[분석 및 프린트] **화면 안**의 마무리 (v1 P-11[종료] 화면을 대신한다)
 *
 * 근거: PAGE_SPEC "M-03 [완료 안내]" · SPEC §2(완료 → 세션 닫기 · 폐기 → P-00) · V2_PLAN §3 M-03 행
 *
 * 2026-12-09 사용자 "화면 안으로 합쳐" — 예전에는 P-07 위에 뜨는 창이었다(리포트 미리보기를 가렸다).
 * 이제 P-07이 끝나면(doneOpen) P-07 제목이 "사진이 나왔어요!"로 바뀌고, 아래 안내 줄 밑에 이 카운트다운 한 줄이 붙는다.
 * 제목 · 안내 문구는 P-07(P07AnalyzePrint.tsx)이 그린다 — 여기는 시간과 세션 닫기만.
 *
 * 띄우는 쪽: P-07 — 인쇄 완료 + (B) 분석 · 서버 전송 완료(또는 실패) 뒤에 openDone() 한다.
 *            인쇄가 실패한 경우에는 M-02[오류·폴백 안내]가 [확인]으로 닫힌 뒤에 온다 (두 창이 겹치지 않는다).
 * 동작: 먼저 DONE_HOLD_SEC(4초) 동안 아무 숫자도 없이 보여 주고(자리는 잡아 둔다),
 *       그다음 "N초 뒤 처음 화면으로 돌아가요"를 DONE_MODAL_SEC(5초) 센 뒤 저절로 닫힌다 — 모두 9초 · 버튼 없음
 *       (2026-12-09 사용자 "너무 빨리 꺼져" — 예전: 바로 5초).
 *       닫힐 때 endSession() 한 번 — 스토어가 세션 닫기(B) · 로컬 데이터 정리 · P-00 이동을 한다.
 *       A는 회차 폴더를 통째로 지우고, B는 개별 사진 · 영상 · PDF를 지운다 (남긴 목소리 · 네컷 · result.json은 보관 일수까지 — 2026-12-02 · retention.ts).
 *
 * 카운트다운은 doneOpen이 될 때 새로 마운트되는 이 컴포넌트가 들고 있어, 다시 열리면 처음부터 센다.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { narrateAfterCurrent, useStopNarrationOnLeave } from '../audio/narration'
import { useSession } from '../store/session'
import { DONE_HOLD_SEC, DONE_MODAL_SEC } from '@shared/constants'

export function DoneCountdown({ className }: { className?: string }): ReactNode {
  const endSession = useSession((s) => s.endSession)
  /** 문구만 보여 주는 중인가 — DONE_HOLD_SEC 뒤 false가 되면 카운트다운을 시작한다 */
  const [holding, setHolding] = useState(true)
  const [left, setLeft] = useState(DONE_MODAL_SEC)
  /** 인쇄가 실패한 채로 온 경우(M-02를 닫은 뒤) · 하루 한도로 사진을 메일로 보낸 경우 — "사진이 나왔어요"라고 말하지 않는다 */
  const printFailed = useSession((s) => s.session.print?.status === 'failed')
  const photoByMail = useSession((s) => s.session.print?.status === 'skipped')

  useStopNarrationOnLeave()
  // 안내 음성 — "사진이 나왔어요!"가 화면에 뜨는 보통의 경우에만 (인쇄 실패 · 메일 안내는 말하지 않는다)
  // 앞 안내("사진을 뽑고 있어요" 등)가 아직 나오고 있으면 끊지 않고 끝난 뒤에 (2026-12-10).
  // 한 번만 — 이어 말하기라 개발 실행(StrictMode)이 effect를 두 번 돌리면 두 번 들렸다
  const said = useRef(false)
  useEffect(() => {
    if (said.current || printFailed || photoByMail) return
    said.current = true
    narrateAfterCurrent('m03-done')
  }, [printFailed, photoByMail])
  /** endSession은 한 번만 — StrictMode · 재렌더로 effect가 다시 돌아도 두 번 부르지 않는다 */
  const ended = useRef(false)

  useEffect(() => {
    const timer = setTimeout(() => setHolding(false), DONE_HOLD_SEC * 1000)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (holding) return undefined
    if (left > 0) {
      const timer = setTimeout(() => setLeft((n) => n - 1), 1000)
      return () => clearTimeout(timer)
    }
    if (!ended.current) {
      ended.current = true
      // 세션 닫기(B) · 로컬 데이터 삭제 · P-00 이동 — 끝나면 doneOpen이 false가 된다
      void endSession()
    }
    return undefined
  }, [holding, left, endSession])

  // 보여 주는 동안은 자리만 잡아 둔다 — 줄이 생길 때 위 안내가 움직이지 않게
  return (
    <p className={className} role="timer" aria-live="off" style={holding ? { visibility: 'hidden' } : undefined}>
      {left}초 뒤 처음 화면으로 돌아가요
    </p>
  )
}
