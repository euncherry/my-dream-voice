/**
 * audio/narration.ts — 화면 안내 음성 · 누름 효과음 재생
 *
 * 파일: public/audio/narration/<이름>.mp3 (안내 음성) · public/audio/sfx/<이름>.mp3 (효과음)
 * 이름 ↔ 대사는 public/audio/narration/_원본대응.txt.
 *
 * 규칙: 안내 음성은 **한 번에 하나** — 새 음성이 시작되면 재생 중이던 음성은 끊긴다 (대기열 없음).
 *       화면을 떠나면(useStopNarrationOnLeave · [뒤로]) 끊는다. 효과음은 음성과 따로 겹쳐도 된다.
 * 파일이 없거나 재생이 안 되면 소리 없이 넘어간다. 녹음 중 잠금(muteClips)은 playClip이 지킨다.
 */

import { useEffect, useRef } from 'react'
import { clipsMuted, playClip, type ClipHandle } from './clips'

const NARRATION = './audio/narration/'
const SFX = './audio/sfx/'

let current: ClipHandle | null = null
/** 음성을 새로 시작하거나 멈출 때마다 올린다 — 이어 말하던 음성(여러 개)이 있으면 그만두게 한다 */
let token = 0
/** 지금 말하고 있는 음성(이어 말하는 것까지) 전부가 끝나면 풀린다 — narrateAfterCurrent가 기다린다 */
let speaking: Promise<void> = Promise.resolve()

/** 이름들을 차례로 말한다 — 도중에 다른 음성이 시작되거나 멈추면(token이 바뀌면) 그만둔다 */
async function speak(names: readonly string[], mine: number): Promise<void> {
  for (const name of names) {
    if (mine !== token) return
    current = playClip(`${NARRATION}${name}.mp3`, 0)
    await current.done
  }
}

/** 안내 음성 — 이름을 여러 개 주면 차례로 이어서 말한다. 재생 중이던 음성은 바로 끊는다 */
export function narrate(...names: string[]): void {
  stopNarration()
  speaking = speak(names, token)
}

/**
 * 재생 중인 안내 음성을 끊지 않고, 다 끝난 뒤에 이어서 말한다 (2026-12-10 — P-06 "네 장을 다 찍었어요!"가
 * P-07 첫 안내에 끊기던 것). 기다리는 사이에 다른 음성이 시작되거나 멈추면(화면을 떠나는 등) 말하지 않는다
 */
export function narrateAfterCurrent(...names: string[]): void {
  const mine = token
  speaking = speaking.then(() => speak(names, mine))
}

/** 재생 중인 안내 음성을 끊는다 */
export function stopNarration(): void {
  token++
  current?.stop()
  current = null
}

/**
 * 효과음은 앱이 뜰 때 미리 불러 둔다 — 누를 때마다 새로 불러 오면 소리가 한 박자 늦게 난다.
 * 같은 소리를 연달아 누르면 처음부터 다시 낸다 (타자음).
 */
const SFX_NAMES = ['consent-check', 'press-detail', 'press-next', 'press-back', 'shutter', 'typing']
const preloaded = new Map<string, HTMLAudioElement>()

/** 소리마다 크기 (0~1, 없으면 1) — 지금은 파일에서 맞춰 두어 비어 있다. 더 줄이고 싶을 때만 쓴다 */
const SFX_VOLUME: Record<string, number> = {}
for (const name of SFX_NAMES) {
  const el = new Audio(`${SFX}${name}.mp3`)
  el.preload = 'auto'
  preloaded.set(name, el)
}

/** 누름음 · 체크음 같은 짧은 효과음 — 안내 음성과 겹쳐도 된다. ⚠️ 녹음 중에는 내지 않는다 */
export function sfx(name: string): void {
  if (clipsMuted()) return
  const el = preloaded.get(name)
  if (!el) {
    void playClip(`${SFX}${name}.mp3`, 0).done
    return
  }
  el.volume = SFX_VOLUME[name] ?? 1
  el.currentTime = 0
  void el.play().catch(() => undefined)
}

/**
 * 이 화면을 떠나면 안내 음성을 끊는다 — 화면 맨 위(진입 안내 효과보다 앞)에서 부른다.
 * 끊기는 한 박자 뒤에 한다 (2026-12-10): 개발 실행(StrictMode)은 화면을 붙이자마자 떼었다 다시 붙여서,
 * 바로 끊으면 앞에서 이어 말하던 음성("사진을 뽑고 있어요" 등)이 개발 앱에서만 잘렸다. 다시 붙으면 끊기를 거두고,
 * 그사이 다음 화면이 새 음성을 시작했으면(token이 바뀌면) 그 음성은 두고 끊지 않는다.
 */
export function useStopNarrationOnLeave(): void {
  const pending = useRef(0)
  useEffect(() => {
    window.clearTimeout(pending.current)
    return () => {
      const mine = token
      pending.current = window.setTimeout(() => {
        if (mine === token) stopNarration()
      }, 0)
    }
  }, [])
}
