/**
 * src/main/reportAudio.ts — 서버로 보낼 녹음 고르기 (B모드 P-07 · 다시 보내기)
 *
 * 2026-12-02 결정: 남긴 목소리 녹음을 서버로 보낸다 — **문장마다 1개 · 최대 2개**, 서버로 가는 이름은
 *   문장 순서대로 `line_1.wav` · `line_2.wav` (서버 API 설명 — multipart `audios`). 말하지 않은 문장은 뺀다.
 * 2026-12-03: PR #5는 회차 녹음 폴더(audio/)의 .wav를 전부 원래 이름으로 실었다. 그러면 버렸어야 할 녹음
 *   (지우기가 실패한 것 · 개발용 띠로 P-05를 다시 들어가 남은 것)까지 나간다. 그래서 폴더를 훑지 않고
 *   **회차 기록(result.json)에 "남긴 녹음"으로 적힌 파일만** 고른다 — 기록에 없는 파일은 폴더에 있어도 보내지 않는다.
 *
 * ⚠️ 보내는 항목은 P-02 동의 문구 · SPEC §6-2 · CLAUDE.md 금지사항 4에 적힌 그대로다 — 바꾸려면 같이 바꾼다.
 * 이 파일은 Electron을 쓰지 않는다 (순수 계산 — 따로 돌려 볼 수 있게). 파일 읽기는 server.ts가 한다.
 */

/** 서버가 받는 녹음 개수 (서버 API 설명 — audios 최대 2) */
export const MAX_REPORT_AUDIOS = 2

/** 기기 안의 녹음 파일 이름 — storage.ts wavFileName이 만드는 꼴 (01_police.wav · 01_police_retry.wav). 경로는 받지 않는다 */
const WAV_FILE_NAME = /^[\w-]+\.wav$/i

export interface KeptAudio {
  /** 문장 번호 (1부터) */
  lineNo: number
  /** 회차 폴더 audio/ 안의 파일 이름 */
  file: string
  /** 서버로 보낼 때의 이름 — line_1.wav · line_2.wav */
  sendAs: string
}

/**
 * 회차 기록(result.json)에서 서버로 보낼 녹음을 고른다.
 *   · 문장 순서(lines)대로, 문장마다 그 문장의 "남긴 녹음" 1개 — 없으면(말하지 않음 · 무음) 그 문장은 뺀다
 *   · 앞의 두 문장까지만 (MAX_REPORT_AUDIOS)
 *   · 파일 이름이 이상하면(경로가 섞임 · .wav가 아님) 뺀다 — 회차 폴더 밖의 파일을 읽지 않게
 *   · 같은 파일을 두 번 싣지 않는다
 * @param record result.json을 읽은 값 — 모양을 믿지 않는다
 */
export function keptAudios(record: unknown): KeptAudio[] {
  if (!record || typeof record !== 'object') return []
  const { lines, speech } = record as { lines?: unknown; speech?: unknown }
  if (!Array.isArray(lines) || !Array.isArray(speech)) return []

  const picked: KeptAudio[] = []
  const used = new Set<string>()
  lines.slice(0, MAX_REPORT_AUDIOS).forEach((line, i) => {
    if (typeof line !== 'string') return
    for (const part of speech as unknown[]) {
      if (!part || typeof part !== 'object') continue
      const { line: partLine, wav } = part as { line?: unknown; wav?: unknown }
      if (partLine !== line || typeof wav !== 'string' || !WAV_FILE_NAME.test(wav)) continue
      const key = wav.toLowerCase() // Windows는 파일 이름의 대소문자를 가리지 않는다
      if (used.has(key)) continue
      used.add(key)
      picked.push({ lineNo: i + 1, file: wav, sendAs: `line_${i + 1}.wav` })
      break // 문장마다 1개
    }
  })
  return picked
}

/** WAV 파일인가 — RIFF … WAVE 머리말과 소리 자료가 조금이라도 있는가 (빈 파일 · 깨진 파일은 보내지 않는다) */
export function looksLikeWav(bytes: Uint8Array): boolean {
  if (bytes.length <= 44) return false
  const tag = (from: number): string => String.fromCharCode(...bytes.subarray(from, from + 4))
  return tag(0) === 'RIFF' && tag(8) === 'WAVE'
}
