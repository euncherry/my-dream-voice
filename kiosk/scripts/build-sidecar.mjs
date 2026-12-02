/**
 * scripts/build-sidecar.mjs — sidecar.exe 빌드 (파이썬 사이드카를 앱에 같이 넣는다 · 2026-12-02)
 *
 *   kiosk> npm run sidecar:build
 *
 * 하는 일
 *   1. sidecar/.venv 만들기 (uv · 파이썬 3.12) + requirements-build.txt 설치
 *   2. 받아쓰기 모델 받기 → sidecar/models/faster-whisper-small (이미 있으면 건너뜀 · 464MB)
 *   3. PyInstaller로 sidecar/dist/sidecar/ 만들기 (sidecar.exe + _internal · 약 180MB)
 *   4. 묶은 exe를 띄워 확인 (같이 넣은 모델 · 인터넷 없이 · 한글 주고받기 · 받아쓰기 길)
 *
 * 결과물(.venv · build · dist · models)은 저장소에 올리지 않는다 (.gitignore).
 * electron-builder가 dist/sidecar 와 models 를 resources/sidecar 로 가져간다 (package.json extraResources).
 *
 * 필요한 것: uv (https://docs.astral.sh/uv/) · 인터넷 (패키지 · 모델 받기 — **빌드할 때만**. 키오스크 PC에는 필요 없다)
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, 'sidecar')
const win = process.platform === 'win32'
const python = join(dir, '.venv', win ? 'Scripts' : 'bin', win ? 'python.exe' : 'python')
const exe = join(dir, 'dist', 'sidecar', win ? 'sidecar.exe' : 'sidecar')
const modelDir = join(dir, 'models', 'faster-whisper-small')

function run(step, command, args, env = {}) {
  console.log(`\n[sidecar:build] ${step}`)
  const result = spawnSync(command, args, {
    cwd: dir,
    stdio: 'inherit',
    env: { ...process.env, PYTHONUTF8: '1', ...env },
  })
  if (result.error) {
    console.error(`[sidecar:build] 실행 실패 (${command}): ${result.error.message}`)
    if (command === 'uv') console.error('uv가 설치되어 있는지 확인하세요 — https://docs.astral.sh/uv/')
    process.exit(1)
  }
  if (result.status !== 0) {
    console.error(`[sidecar:build] 실패 — ${step} (exit ${result.status})`)
    process.exit(result.status ?? 1)
  }
}

/** smoke_test.mjs의 SPEECH_TEXT와 같은 문장 — 확정 문장 표의 경찰관 만 5세 ① */
const SPEECH_TEXT = '저기 수상한 사람 발견!'

/** Windows 음성 합성(System.Speech)으로 16kHz · 모노 · 16bit WAV를 만든다. 안 되면 null */
function makeSpeechWav() {
  const out = join(mkdtempSync(join(tmpdir(), 'mdv-sidecar-speech-')), 'speech.wav')
  // 한글이 든 명령은 -EncodedCommand(UTF-16LE base64)로 넘긴다 — 코드 페이지에 따라 깨지지 않게
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice('Microsoft Heami Desktop')
$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile('${out.replace(/'/g, "''")}', $f)
$s.Speak('${SPEECH_TEXT}')
$s.Dispose()
`
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { stdio: 'ignore', timeout: 30_000, windowsHide: true },
  )
  return result.status === 0 && existsSync(out) && statSync(out).size > 10_000 ? out : null
}

function folderMb(path) {
  let total = 0
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const full = join(path, entry.name)
    total += entry.isDirectory() ? folderMb(full) * 1024 * 1024 : statSync(full).size
  }
  return Math.round(total / 1024 / 1024)
}

if (!existsSync(python)) run('1/4 가상 환경 만들기 (python 3.12)', 'uv', ['venv', '--python', '3.12', '.venv'])
run('1/4 패키지 설치', 'uv', ['pip', 'install', '--python', python, '-r', 'requirements-build.txt'])

run('2/4 받아쓰기 모델', python, ['fetch_model.py'])

// 돌고 있는 sidecar.exe가 있으면 dist 폴더를 못 지운다 (개발 앱 · 설치판이 그 파일을 잡고 있다)
if (existsSync(exe)) {
  try {
    renameSync(exe, exe + '.probe')
    renameSync(exe + '.probe', exe)
  } catch {
    console.error('[sidecar:build] sidecar.exe가 실행 중입니다 — 개발 앱(npm run dev)을 끄고 다시 실행해 주세요')
    process.exit(1)
  }
}

// PyInstaller는 VC 런타임 DLL(msvcp140 · vcruntime140)을 PATH에서 처음 찾은 것으로 가져온다 — 그대로면 이 PC에 깔린
// 다른 프로그램(JDK 등)의 오래된 것이 섞인다. 파이썬 폴더와 Windows 폴더만 보이게 하고 묶는다
const pythonHome = spawnSync(python, ['-c', 'import sys; print(sys.base_prefix)'], { encoding: 'utf8' }).stdout.trim()
const cleanPath = win
  ? [pythonHome, join(process.env.SystemRoot ?? 'C:\\Windows', 'System32'), process.env.SystemRoot ?? 'C:\\Windows'].join(';')
  : process.env.PATH

// onedir  : 한 폴더로 — onefile은 켤 때마다 임시 폴더에 풀어 느리고 프로세스가 둘이 된다
// console : stdin/stdout 파이프로 주고받는다 — 창 없는 모드(--noconsole)는 쓰지 않는다 (Electron이 windowsHide로 띄운다)
run('3/4 PyInstaller', python, [
  '-m', 'PyInstaller', '--noconfirm', '--clean', '--onedir', '--console', '--name', 'sidecar',
  '--distpath', 'dist', '--workpath', 'build', '--specpath', 'build',
  // faster_whisper: VAD 모델(assets/silero_vad_*.onnx)은 훅이 없다 — 이게 없으면 빌드 · 시작은 멀쩡하고 첫 받아쓰기에서 실패한다
  '--collect-data', 'faster_whisper', '--collect-all', 'ctranslate2', '--collect-all', 'onnxruntime',
  // av (PyAV · FFmpeg): 넣지 않는다 — WAV는 sidecar.py가 직접 읽는다(read_wav). 74MB 줄고, 휠에 든 GPL 코덱 DLL을 배포하지 않는다
  // hf_xet: 모델 내려받기 도우미 — 오프라인에서는 쓰지 않는다
  '--exclude-module', 'av', '--exclude-module', 'hf_xet',
  // UTF-8 모드를 exe에 넣는다 (묶은 exe는 PYTHONUTF8 환경 변수를 무시한다) — sidecar.py use_utf8_io() 뒤의 둘째 겹
  '--python-option', 'X utf8',
  // UPX로 누르지 않는다 — DLL이 깨지거나 백신이 오탐하는 일이 있다
  '--noupx',
  'sidecar.py',
], { PATH: cleanPath, Path: cleanPath })
if (!existsSync(exe)) {
  console.error(`[sidecar:build] sidecar.exe가 만들어지지 않았습니다 (${exe})`)
  process.exit(1)
}

const internal = join(dir, 'dist', 'sidecar', '_internal')

// NVIDIA cuDNN — ctranslate2 휠에 딸려 오는 GPU용 파일이다. CPU로만 도는 키오스크는 쓰지 않고(불러오는 곳이 없다),
// NVIDIA 라이선스 파일이라 설치판에 넣지 않는다
for (const name of readdirSync(join(internal, 'ctranslate2'))) {
  if (/^cudnn.*\.dll$/i.test(name)) {
    rmSync(join(internal, 'ctranslate2', name))
    console.log(`[sidecar:build] 뺌 — ctranslate2/${name} (NVIDIA cuDNN · CPU에서는 쓰지 않는다)`)
  }
}

// 꼭 있어야 하는 것 — 빠져도 PyInstaller는 성공으로 끝나고, 키오스크에서 처음 쓸 때 실패한다
const must = [
  ['python3*.dll', (n) => /^python3\d+\.dll$/i.test(n), internal],
  ['vcruntime140.dll', (n) => n.toLowerCase() === 'vcruntime140.dll', internal],
  ['msvcp140.dll', (n) => n.toLowerCase() === 'msvcp140.dll', internal],
  ['ctranslate2.dll', (n) => n.toLowerCase() === 'ctranslate2.dll', join(internal, 'ctranslate2')],
  ['libiomp5md.dll', (n) => n.toLowerCase() === 'libiomp5md.dll', join(internal, 'ctranslate2')],
  ['silero_vad*.onnx', (n) => /^silero_vad.*\.onnx$/i.test(n), join(internal, 'faster_whisper', 'assets')],
]
const missing = win
  ? must.filter(([, test, where]) => !existsSync(where) || !readdirSync(where).some(test)).map(([name]) => name)
  : []
if (missing.length > 0) {
  console.error(`[sidecar:build] 묶은 폴더에 빠진 파일 — ${missing.join(', ')}`)
  process.exit(1)
}
if (existsSync(join(internal, 'av')) || existsSync(join(internal, 'av.libs'))) {
  console.error('[sidecar:build] PyAV(av)가 묶은 폴더에 들어 있습니다 — --exclude-module av 를 확인해 주세요')
  process.exit(1)
}

// 실제 말소리로도 확인한다 — Windows에 한국어 음성(Heami)이 있으면 문장 하나를 만들어 받아써 본다 (아이 목소리가 아닌 합성음).
// 삐 소리만으로는 글자가 나오는 길(해독 · 단어 신뢰도 · JSON)이 돌지 않는다. 음성이 없는 PC에서는 건너뛴다
const speechWav = win ? makeSpeechWav() : null
if (!speechWav) console.log('[sidecar:build] 한국어 음성(Microsoft Heami)이 없어 말소리 확인은 건너뜁니다')

run('4/4 묶은 exe 확인', process.execPath, ['smoke_test.mjs', exe, modelDir, ...(speechWav ? [speechWav] : [])])

console.log(
  `\n[sidecar:build] 끝 — dist/sidecar ${folderMb(join(dir, 'dist', 'sidecar'))}MB + models/faster-whisper-small ${folderMb(modelDir)}MB`,
)
