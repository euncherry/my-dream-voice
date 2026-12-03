// 묶은 sidecar.exe 확인 — 앱(src/main/stt.ts)과 같은 방식으로 띄운다 (build.ps1 4단계)
//   node smoke_test.mjs <sidecar.exe> <모델 폴더> [wav ...]
//
// 확인하는 것: 같이 넣은 모델로 뜨는가(인터넷 없이) · 한글이 깨지지 않고 오가는가 · 보조 소리를 판정하지 않는가 ·
//              소리 개수(나온 개수 · 나와야 할 개수 — 2026-12-02 PR #5)가 비교한 문장 기준으로 나오는가 ·
//              없는 파일을 줘도 죽지 않는가 · (wav를 주면) 받아쓰기
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const [exe, modelDir, ...wavs] = process.argv.slice(2)
if (!exe || !modelDir) {
  console.error('usage: node smoke_test.mjs <sidecar.exe> <model dir> [wav ...]')
  process.exit(2)
}

const proc = spawn(exe, [], {
  windowsHide: true,
  env: {
    ...process.env,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    MDV_WHISPER_MODEL: modelDir,
    // 인터넷으로 나가면 실패하게 — 죽은 프록시 · 빈 캐시 폴더
    HTTPS_PROXY: 'http://127.0.0.1:9',
    HTTP_PROXY: 'http://127.0.0.1:9',
    HF_HOME: mkdtempSync(join(tmpdir(), 'mdv-sidecar-smoke-')),
  },
})

let stderr = ''
proc.stderr.on('data', (c) => (stderr += c.toString('utf8')))
const waiting = new Map()
let onReady
const ready = new Promise((r) => (onReady = r))
const startedAt = Date.now()
createInterface({ input: proc.stdout }).on('line', (line) => {
  let msg
  try {
    msg = JSON.parse(line)
  } catch {
    return
  }
  if (msg.ready) onReady(Date.now() - startedAt)
  else waiting.get(String(msg.id))?.(msg)
})

function fail(why) {
  console.error(`[smoke] 실패 — ${why}\n--- stderr ---\n${stderr.slice(-2000)}`)
  proc.kill()
  process.exit(1)
}
proc.on('exit', (code) => fail(`사이드카가 꺼짐 (exit ${code})`))
const timer = setTimeout(() => fail('시간 초과 (120초)'), 120_000)

let seq = 0
const send = (line) =>
  new Promise((resolve) => {
    const id = String(++seq)
    waiting.set(id, resolve)
    proc.stdin.write(`${id}|${line}\n`)
  })

const readyMs = await ready
if (!stderr.includes('model=local')) fail('같이 넣은 모델을 쓰지 않았다 (model=local 로그 없음)')
console.log(`[smoke] 준비 ${readyMs}ms · 같이 넣은 모델`)

// 소리 개수 — { detected: 나온 개수, expected: 비교한 문장에 나와야 할 개수 } (sidecar.py _jamo_check)
const countIs = (c, detected, expected) => c?.detected === detected && c?.expected === expected

const text = '저기 수상한 사람 발견 꼼짝 마라 손 들어'
const a = await send(`analyze|police|5|${text}`)
if (a.text !== text) fail(`한글이 깨짐 — 보낸 것 "${text}" / 받은 것 "${a.text}"`)
// 두 문장 전체: 모음 사이 ㄹ = 사람 · 마라 (2) / 모음 앞 ㅅ·ㅆ = 수 · 상 · 사 · 손 (4)
if (a.retry !== false || !countIs(a.phonemes?.['모음사이ㄹ'], 2, 2) || !countIs(a.phonemes?.['다른모음앞ㅅㅆ'], 4, 4)) {
  fail(`판정이 다름 — ${JSON.stringify(a)}`)
}
const a4 = await send('analyze|police|4|도둑 잡으러 출동 우리가 도와줄게요')
if (JSON.stringify(Object.keys(a4.phonemes ?? {})) !== '["모음사이ㄹ"]') {
  fail(`만 4세는 모음 사이 ㄹ만 판정해야 한다 — ${JSON.stringify(a4.phonemes)}`)
}
console.log('[smoke] 한글 주고받기 · 판정 항목 OK')

const missing = await send('stt|C:\\no\\such\\file.wav|저기 수상한 사람 발견!')
if (!missing.error) fail(`없는 파일인데 오류가 아니다 — ${JSON.stringify(missing)}`)
const alive = await send(`analyze|police|5|${text}`)
if (alive.cmd !== 'analyze') fail('오류 뒤에 사이드카가 죽었다')
console.log('[smoke] 오류 뒤에도 살아 있음 OK')

// 받아쓰기 길(파일 열기 → VAD → 모델)이 도는지 — 만든 1초짜리 삐 소리로 (말이 아니라 무음으로 나오면 된다).
// 패키지 버전이 안 맞으면 여기서 걸린다 (예: av 19 — TypeError)
function toneWav() {
  const rate = 16_000
  const samples = rate
  const buf = Buffer.alloc(44 + samples * 2)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + samples * 2, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(1, 22) // mono
  buf.writeUInt32LE(rate, 24)
  buf.writeUInt32LE(rate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++) buf.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2)
  // 한글이 든 경로로 — 경로가 깨지지 않는지도 같이 본다
  const dir = mkdtempSync(join(tmpdir(), 'mdv-사이드카-'))
  const path = join(dir, '삐.wav')
  writeFileSync(path, buf)
  return path
}
const tone = await send(`stt|${toneWav()}|저기 수상한 사람 발견!`)
if (tone.error) fail(`받아쓰기 길이 돌지 않는다 — ${tone.error}`)
console.log(`[smoke] 받아쓰기 길 OK (${tone.silent ? '무음으로 판단' : '글자: ' + tone.transcript})`)

// 말소리 WAV(빌드 스크립트가 합성음으로 만든 것 — scripts/build-sidecar.mjs SPEECH_TEXT와 같은 문장)를 주면
// 글자가 나오는 길까지 본다: 무음이 아니어야 하고, 신뢰도가 숫자여야 하고, 받아쓴 글자가 문장과 대체로 맞아야 한다
const SPEECH_TEXT = '저기 수상한 사람 발견!'
const letters = (s) => [...String(s).replace(/[^\p{L}\p{N}]/gu, '')]
for (const wav of wavs) {
  const t = Date.now()
  const r = await send(`stt|${wav}|${SPEECH_TEXT}`)
  if (r.error) fail(`받아쓰기 실패 — ${wav} · ${r.error}`)
  if (r.silent !== false) fail(`말소리인데 무음으로 나왔다 — ${wav}`)
  if (typeof r.avgConfidence !== 'number' || typeof r.lowConfidence !== 'boolean') {
    fail(`받아쓰기 답의 모양이 다르다 — ${JSON.stringify(r)}`)
  }
  const want = letters(SPEECH_TEXT)
  const got = new Set(letters(r.transcript))
  const hit = want.filter((ch) => got.has(ch)).length / want.length
  if (hit < 0.6) fail(`받아쓴 글자가 문장과 너무 다르다 — "${r.transcript}" (맞은 글자 ${Math.round(hit * 100)}%)`)
  // 문장 하나 판정(analyze_line)까지 — 앱(analysis.ts)이 쓰는 명령
  const judged = await send(`analyze_line|police|5|0|${r.transcript}`)
  // 문장 1("저기 수상한 사람 발견")에 나와야 할 모음 사이 ㄹ은 1개(사람) — 두 문장 전체(2개)가 아니다
  const rieul = judged.phonemes?.['모음사이ㄹ']
  if (judged.error || judged.retry !== false || rieul?.expected !== 1 || rieul?.detected < 1) {
    fail(`문장 판정이 다르다 — ${JSON.stringify(judged)}`)
  }
  console.log(`[smoke] 말소리 받아쓰기 · 문장 판정 OK (${Date.now() - t}ms) — ${r.transcript}`)
}

// 한 문장만 받아써진 경우 — 그 문장과만 비교해야 한다 (두 문장 전체와 비교하면 문장 게이트에 걸린다)
const one = await send('analyze_line|police|5|1|꼼짝마라. 손들어.')
if (one.retry !== false || one.cer !== 0) fail(`문장 하나 판정(analyze_line)이 다르다 — ${JSON.stringify(one)}`)
// 나와야 할 개수도 그 문장 기준 — 문장 2("꼼짝 마라 손 들어"): 모음 사이 ㄹ = 마라 (1) / 모음 앞 ㅅ·ㅆ = 손 (1)
// (두 문장 전체의 개수 2 · 4와 비교하면 완벽하게 말해도 비율이 모자라 '다르게 인식됨'이 된다 — 2026-12-03)
if (!countIs(one.phonemes?.['모음사이ㄹ'], 1, 1) || !countIs(one.phonemes?.['다른모음앞ㅅㅆ'], 1, 1)) {
  fail(`문장 하나의 소리 개수가 다르다 — ${JSON.stringify(one.phonemes)}`)
}
// 띄어 받아써져도 글자가 맞으면 개수는 같다 — "꼼짝 마 라, 손 들어!" (공백 · 문장부호는 세기 전에 뺀다 — 2026-12-03)
const spaced = await send('analyze_line|police|5|1|꼼짝 마 라, 손 들어!')
if (spaced.cer !== 0 || !countIs(spaced.phonemes?.['모음사이ㄹ'], 1, 1) || !countIs(spaced.phonemes?.['다른모음앞ㅅㅆ'], 1, 1)) {
  fail(`띄어 받아쓴 문장의 소리 개수가 다르다 — ${JSON.stringify(spaced)}`)
}
// 소리를 다르게 말하면 나온 개수가 준다 — "꼼짝 마다 돈 들어"
const off = await send('analyze_line|police|5|1|꼼짝 마다 돈 들어')
if (!countIs(off.phonemes?.['모음사이ㄹ'], 0, 1) || !countIs(off.phonemes?.['다른모음앞ㅅㅆ'], 0, 1)) {
  fail(`다르게 말한 문장의 소리 개수가 다르다 — ${JSON.stringify(off.phonemes)}`)
}
// ㅆ으로 받아써진 것은 ㅅ으로 세지 않는다 (2026-12-03) — "싸람" · "쏜"은 빠지고, 소리가 [발싸]인 "발사"만 둘 다 맞다
for (const [line, want] of [
  ['police|5|0|저기 수상한 사람 발견!', [3, 3]],
  ['police|5|0|저기 수상한 싸람 발견!', [2, 3]],
  ['police|5|0|저기 쑤쌍한 싸람 발견!', [0, 3]],
  ['police|5|1|꼼짝 마라, 쏜 들어!', [0, 1]],
  ['astronaut|5|0|우주선 발사 준비 끝!', [2, 2]],
  ['astronaut|5|0|우주선 발싸 준비 끝!', [2, 2]],
  ['astronaut|5|0|우주선 바싸 준비 끝!', [2, 2]],
  ['astronaut|5|0|우주썬 발싸 준비 끝!', [1, 2]],
  ['astronaut|5|0|우주던 발다 준비 끝!', [0, 2]],
  // 문장 첫 글자는 세지 않는다 — 크리에이터 만 5세 문장 2의 '새' (다른 문장의 첫 글자는 빼지 않는다)
  ['creator|5|1|새로운 영상이 나왔어요!', [1, 1]],
  ['creator|5|1|대로운 영상이 나왔어요!', [1, 1]],
  ['creator|5|1|로운 영상이 나왔어요!', [1, 1]],
  ['creator|5|1|새로운 영앙이 나왔어요!', [0, 1]],
  ['creator|6+|0|여러분, 새로운 영상이 나왔어요!', [2, 2]],
  ['police|5|0|수상한 사람 발견!', [3, 3]],
  // 받아쓰기가 없는 문장 — 나와야 할 개수는 그대로, 나온 개수 0 (앱이 분모를 두 문장 전체로 세는 데 쓴다)
  ['police|5|0|', [0, 3]],
  ['creator|5|1|', [0, 1]],
]) {
  const r = await send(`analyze_line|${line}`)
  if (!countIs(r.phonemes?.['다른모음앞ㅅㅆ'], ...want)) fail(`ㅅ · ㅆ 개수가 다르다 — ${line} · ${JSON.stringify(r.phonemes)} (맞는 값 ${want})`)
}
console.log('[smoke] ㅅ과 ㅆ 구분 OK')
// 빠진 직업(의사 · 로봇개발자 — 2026-12-02)은 설정이 없다
const gone = await send('analyze_line|doctor|5|0|어디가 아파서 왔어요')
if (Object.keys(gone.phonemes ?? {}).length !== 0 || !gone.warn) fail(`빠진 직업인데 판정했다 — ${JSON.stringify(gone)}`)
console.log('[smoke] 문장 하나 판정 · 소리 개수 OK')

clearTimeout(timer)
proc.removeAllListeners('exit')
proc.kill()

// 모델이 없으면 몰래 받지 않고 바로 꺼지는가 (포장이 잘못된 설치판 — exit 3)
const noModel = spawnSync(exe, [], {
  windowsHide: true,
  timeout: 60_000,
  input: '',
  env: { ...process.env, MDV_WHISPER_MODEL: join(tmpdir(), 'mdv-no-such-model'), HTTPS_PROXY: 'http://127.0.0.1:9' },
})
if (noModel.status !== 3) {
  console.error(`[smoke] 실패 — 모델이 없을 때 exit 3이어야 한다 (exit ${noModel.status})\n${noModel.stderr?.toString('utf8').slice(-600)}`)
  process.exit(1)
}
console.log('[smoke] 모델 없으면 바로 꺼짐 OK')

console.log('[smoke] 통과')
process.exit(0)
