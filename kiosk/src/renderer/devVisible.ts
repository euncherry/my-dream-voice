/**
 * renderer/devVisible.ts — 개발용 띠(DevBar) · 화면별 개발용 줄(DevStrip)을 보이나 (2026-12-10 사용자 "관리자 페이지에서 dev 모드 끄기 켜기")
 *
 * 값은 메인의 settings.json `devBar`(기본 켬) — 앱이 켜질 때 envInfo로 한 번 읽고, D-02에서 바꾸면 그 자리에서 setDevVisible로 바꾼다.
 * 읽기 전에는 숨긴다 — 끈 기계에서 켜지는 순간 띠가 잠깐 비치지 않게.
 * 숨기는 것은 보이는 것만이다 — 카메라 · 인쇄 · 서버 · 손님 흐름은 그대로다.
 */

import { useSyncExternalStore } from 'react'

let visible = false
const listeners = new Set<() => void>()

export function setDevVisible(on: boolean): void {
  if (visible === on) return
  visible = on
  for (const fn of listeners) fn()
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function useDevVisible(): boolean {
  return useSyncExternalStore(subscribe, () => visible)
}

void window.api.system
  .envInfo()
  .then((env) => setDevVisible(env.devBar))
  .catch(() => setDevVisible(true))
