/**
 * src/main/sendRetry.ts — 서버 전송이 실패하면 그 자리에서 2번 더 (2026-12-08 · SPEC 12-08)
 *
 * 사용자: "500 및 에러뜨면 2번 더 시도". 다시 보내도 결과가 같을 실패는 바로 실패로 둔다.
 *   다시 보낸다: 서버 5xx · 연결 실패 · 시간 초과
 *   바로 실패:  4xx(보낸 것이 잘못됨) · 리포트 PDF 실패 · 그 밖의 오류
 * 같은 회차를 다시 받아도 서버가 한 번만 처리한다(alreadyProcessed) — 시간 초과 뒤 다시 보내도 메일은 한 번이다.
 * 그래도 실패하면 sendReport가 실패로 돌려주고, retention.ts가 하루 간격으로 다시 보낸다.
 *
 * electron을 부르지 않는다 — 혼자 시험할 수 있게.
 */

/** 다시 보내기 전 쉬는 시간 — 2번 더 보내므로 2개 */
export const SEND_RETRY_DELAYS_MS = [2_000, 5_000] as const

/** 서버가 2xx가 아닌 답을 줬다 */
export class ServerHttpError extends Error {
  constructor(readonly status: number) {
    super(`서버 오류 ${status}`)
    this.name = 'ServerHttpError'
  }
}

export type RetryVerdict = (e: unknown) => boolean

export async function withSendRetries<T>(
  attempt: (n: number) => Promise<T>,
  retryable: RetryVerdict,
  delays: readonly number[] = SEND_RETRY_DELAYS_MS,
  log: (line: string) => void = (line) => console.warn(line),
): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await attempt(n)
    } catch (e) {
      const wait = delays[n - 1]
      if (wait === undefined || !retryable(e)) throw e
      log(`[server] 전송 실패 ${n}번째 — ${(e as Error).message} · ${wait / 1000}초 뒤 다시 보낸다`)
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
}
