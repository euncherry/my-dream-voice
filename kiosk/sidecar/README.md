# 마이 드림 보이스 — 받아쓰기 · 판정 사이드카

Electron 키오스크(`src/main/stt.ts`)가 띄우는 파이썬 프로그램. stdin/stdout으로 한 줄씩 주고받으며,
아이 녹음을 받아쓰고(faster-whisper) 목표 소리가 나온 개수를 센다 (비율 판정은 앱 — `src/main/phoneme.ts`). **받아쓰기 · 판정은 기기 안에서만 한다 — 사이드카는 녹음 · 받아쓴 글자를 어디로도 보내지 않는다** (외부 STT · 분석 서비스를 쓰지 않는다 — CLAUDE.md 금지사항 3).
사이드카가 인터넷을 쓰는 것은 개발 실행에서 모델 폴더가 없을 때 모델을 내려받는 것뿐이다 — 묶은 exe는 인터넷 없이 돈다 (아래).

> 2026-12-02 — 예전 문장: "녹음 · 받아쓰기는 기기 밖으로 나가지 않는다." 같은 날 **목소리 서버 전송**을 정해, B모드에서 문장마다 남긴 녹음(인식이 더 잘된 1개 · 최대 2개)은 서버로 보내 보관한다. 그 전송은 사이드카가 아니라 **앱(메인 프로세스)의 P-07 전송 몫**이다 (`src/main/server.ts` · `reportAudio.ts` — 2026-12-03 구현). 서버는 보관만 하고 분석하지 않는다. 받아쓴 글자 · 인식률(CER) · 아래의 자모 개수는 그대로 서버로 보내지 않는다.

## 앱에 같이 넣는다 (2026-12-02)

키오스크 PC에 **파이썬 · 인터넷이 없어도** 돌도록, 설치판에 아래 둘을 같이 넣는다.

| 무엇 | 어디서 | 설치판 안 |
| --- | --- | --- |
| `sidecar.exe` + `_internal/` (파이썬 · faster-whisper 포함 · 약 180MB) | `npm run sidecar:build` → `sidecar/dist/sidecar/` | `resources/sidecar/` |
| 받아쓰기 모델 faster-whisper small (464MB) | 같은 명령 → `sidecar/models/faster-whisper-small/` | `resources/sidecar/models/faster-whisper-small/` |

`npm run dist`가 `sidecar:build`를 먼저 돌린다. 결과물(`.venv` · `build` · `dist` · `models`)은 저장소에 올리지 않는다.

### 빌드

```bash
# kiosk 폴더에서
npm run sidecar:build
```

1. `sidecar/.venv` 만들기 (uv · 파이썬 3.12) + `requirements-build.txt` 설치
2. 모델 받기 (`fetch_model.py` — Hugging Face `Systran/faster-whisper-small` · 이미 있으면 건너뜀)
3. PyInstaller (`--onedir --console` · PyAV는 넣지 않는다 — 아래)
4. 묶은 exe 확인 (`smoke_test.mjs` — 같이 넣은 모델 · 인터넷 막고 · 한글 주고받기 · 받아쓰기 길 · 모델이 없으면 바로 꺼지는지 ·
   Windows 한국어 음성(Heami)이 있으면 합성한 말소리를 실제로 받아써 본다)

빌드가 같이 챙기는 것: 모델 버전 · SHA-256 확인 · VC 런타임 DLL을 파이썬 · Windows 폴더에서만 가져오기(PATH 정리) ·
NVIDIA cuDNN DLL 빼기(ctranslate2 휠에 딸려 오는 GPU용 파일 — CPU에서는 안 쓴다) · 꼭 있어야 하는 파일 확인

필요한 것: [uv](https://docs.astral.sh/uv/) · 인터넷 (**빌드할 때만**). 시스템에 파이썬이 없어도 된다 (uv가 받는다).

> ⚠️ 패키지 버전은 `requirements-build.txt`에 **전부** 고정해 두었다 (`uv pip freeze`). 버전을 올리면 `npm run sidecar:build`로 다시 확인한다.
> 돌고 있는 `sidecar.exe`가 있으면(개발 앱) 빌드가 멈춘다 — 앱을 끄고 다시 돌린다.

**PyAV(FFmpeg)는 묶은 exe에 넣지 않는다.** 키오스크가 저장하는 녹음은 늘 16kHz · 모노 · 16bit WAV라 `sidecar.py`의 `read_wav`가
직접 읽는다. 그래서 exe가 74MB 줄고, PyAV 휠에 든 GPL 코덱(libx264 · libx265) DLL을 같이 배포하지 않으며,
PyAV 버전에 따라 받아쓰기가 깨지는 일(av 19 + faster-whisper 1.2.1 → `TypeError: ... 'metadata_errors'`)도 없다.
파이썬으로 돌릴 때는 PyAV가 깔려 있으면 다른 형식의 파일도 받아쓴다 (그때는 `av<19`).

**묶은 exe는 같이 넣은 모델만 쓴다.** 모델 폴더가 없으면 내려받지 않고 바로 꺼진다(exit 3) — 설치판 포장이 잘못된 것이다.

### 같이 배포되는 것의 라이선스

faster-whisper · CTranslate2 · onnxruntime · Silero VAD · 모델(Systran/faster-whisper-small) = MIT, tokenizers · huggingface_hub = Apache-2.0,
numpy = BSD-3, PyInstaller 부트로더 = 예외 조항으로 상용 배포 가능. 설치판에 고지문(THIRD_PARTY_NOTICES)을 넣을지는 법무와 정한다.

### 앱이 사이드카를 띄우는 순서 (`src/main/stt.ts`)

| 실행 | 순서 |
| --- | --- |
| 설치판 | 묶은 exe → (없으면) `python sidecar.py` |
| 개발 (`npm run dev`) | `python sidecar.py` → (파이썬이 없거나 바로 꺼지면) 묶은 exe (`sidecar/dist/sidecar/sidecar.exe`) |

- `MDV_SIDECAR=exe` 또는 `python` — 한쪽만 쓰게 한다
- `MDV_PYTHON` — 파이썬 경로 (기본 `python`)
- 모델: `sidecar/models/faster-whisper-small`이 있으면 앱이 그 경로를 `MDV_WHISPER_MODEL`로 넘긴다 (인터넷 안 씀).
  없으면 예전처럼 사이드카가 Hugging Face에서 `small`을 받는다

## 개발 — 파이썬으로 바로 돌리기

`sidecar.py`를 고칠 때는 파이썬으로 돌리는 쪽이 편하다 (묶은 exe는 다시 빌드해야 바뀐다).

```bash
pip install -r requirements.txt        # 또는 npm run sidecar:build 가 만든 .venv 사용
python sidecar.py
```

## 프로토콜 (한 줄씩 · UTF-8)

```
stdout  {"ready": true}                                   모델을 읽은 뒤 한 번
stdin   <id>|stt|<wav 절대경로>|<목표 문장>
stdout  {"id", "cmd": "stt", "silent": bool, "transcript", "elapsedMs", "avgConfidence", "lowConfidence"}
stdin   <id>|analyze_line|<직업>|<연령>|<문장 번호 0·1>|<그 문장의 받아쓰기>     ← 앱은 이것을 쓴다 (문장마다 따로)
stdout  {"id", "cmd": "analyze_line", "line", "retry": bool, "cer": float, "phonemes": {...}, "text"}
stdin   <id>|analyze|<직업>|<연령>|<두 문장을 이은 받아쓰기>                       ← 예전 방식 (남겨 둠)
stdout  {"id", "cmd": "analyze", "retry": bool, "cer": float, "phonemes": {...}, "text"}
stdout  {"id", "error": "..."}                            그 요청만 실패 — 사이드카는 계속 돈다
```

- `phonemes`의 값 — 판정 항목마다 `{"detected": <받아쓰기에 나온 횟수>, "expected": <목표 문장에 나와야 할 횟수>}`다 (2026-12-03 — 예전: `true` / `false`). 예: `{"모음사이ㄹ": {"detected": 2, "expected": 3}}`
  - `expected`는 **비교한 문장 기준**이다 — `analyze`는 두 문장 전체, `analyze_line`은 그 문장 하나. 공백 · 문장부호를 빼고 센다
  - 앱은 값의 모양이 다르면(예전 `sidecar.exe`) 분석 실패로 본다 (`phoneme.ts` `parsePhonemeCounts`) — `npm run sidecar:build`로 다시 만든다
- 직업: `police` / `astronaut` / `singer` / `creator` · 연령: `4` / `5` / `6+`
- stdin · stdout은 **UTF-8로 고정**한다 (`use_utf8_io`) — 한국어 Windows의 파이프 기본값(cp949)이면 목표 문장 · 받아쓰기가 깨진다

## 판정

확정 문장 표(2026-12-01)대로 **두 가지만** 판정한다. 받침 ㄹ · ㅣ 앞 ㅅ은 보조 소리라 판정하지 않는다.

| 항목 | 설명 | 연령 |
| --- | --- | --- |
| `모음사이ㄹ` | 모음과 모음 사이의 ㄹ (예: 사람 · 우주로) | 만 4 · 5 · 6+ |
| `다른모음앞ㅅㅆ` | ㅣ가 아닌 모음 앞의 ㅅ (예: 수상한 · 소리). ㅆ은 "발사"의 [싸]만 — 아래 "ㅅ과 ㅆ" | 만 5 · 6+ |

1. **VAD** — 말이 없으면 `silent`
2. **문장 게이트** — 받아쓰기와 **그 문장**의 글자 CER(공백 · 문장부호 무시)이 0.55를 넘으면 `retry: true`. **앱은 이 값을 소리 판정에 쓰지 않는다** (2026-12-03 사용자 확정 — 로그에만 남긴다).
   앱은 문장마다 따로 묻는다 — 두 문장을 이어 비교하면, 한 문장만 받아써진 회차는 CER이 0.5 안팎이 되어 잘 말한 문장까지 걸린다
3. **음소 판정** — 받아쓰기를 자모로 풀어 그 소리가 나온 개수를 센다 (문장마다 따로 · 앱이 문장별 개수를 소리 하나로 더해 비율로 본다 — 아래. 2026-12-03 — 예전: 있다 / 없다)

### 개수 비율 판정 (2026-12-02 결정 · 2026-12-03 구현)

판정을 "있다 / 없다"에서 **개수 비율**로 바꿨다 (PR #5를 문장마다 판정과 맞췄다):

- 사이드카가 판정 항목마다 **detected**(받아쓰기에 그 소리가 나온 횟수)와 **expected**(목표 문장에 그 소리가 나와야 할 횟수)를 센다
- 앱(`phoneme.ts`)이 더한 `detected ÷ expected`가 **절반 이상**이면 "잘 인식됨", 미만이면 "다르게 인식됨", `expected`가 0이면 "살펴보지 못함"으로 본다 (리포트에 적는 말은 "잘 인식되었어요" / 그 밖은 "잘 인식되지 않았어요" — 2026-12-04 · `kiosk/src/shared/report.ts`)

PR #5와 다르게 정한 것과 남은 것 (2026-12-03 · SPEC T-4 · `../../V2_BUILD_CHECKLIST.md` 9단계):

| 항목 | 지금 |
| --- | --- |
| 문장별 분모 | `analyze_line`으로 **문장마다** 센다 (PR #5는 두 문장을 이은 것). **그 소리의 목표 낱말이 든 문장**을 더하고, **분모는 두 문장 전체**다 — 말하지 않았거나 받아쓰기가 없는 문장도 나와야 할 개수에 넣고 나온 개수는 0으로 센다 (2026-12-03 사용자 확정 · 기획자 판정 규칙과 같다 — 예전: 받아쓰기가 있는 문장만). 앱은 받아쓰기가 없는 문장도 빈 글자로 보내 나와야 할 개수를 받는다(한 문장도 없으면 부르지 않는다). 문장별 나온 개수는 나와야 할 개수까지만 센다 |
| 기준값 | **절반 이상**(1/2) — 2개 중 1개면 "잘 인식됨" (2026-12-03 사용자 확정 · 기획자 판정 규칙과 같은 기준. 처음 넣은 값은 2/3, PR #5는 0.67 — 둘 다 2개 중 1개가 떨어졌다). 기준은 앱(`phoneme.ts`)에만 있다 — 사이드카는 개수만 세므로 다시 만들지 않아도 된다 |
| 보조 소리 | 보조 소리(받침 ㄹ · ㅣ 앞 ㅅ)는 세지 않는다 (PR #5는 주 소리와 더해서 셌다) |
| ㅅ과 ㅆ | **ㅆ으로 받아써진 것은 ㅅ으로 세지 않는다** — "사람 → 싸람"은 나온 개수에서 빠진다. 소리가 [발싸]인 "발사"가 든 문장에서만 글자 "싸"를 "사"로 본다 (`SSANG_OK`). 2026-12-03 사용자 확정 · 기획자 판정 규칙과 같다 (PR #5는 모든 자리에서 ㅅ · ㅆ을 같이 셌다). 세는 쪽이 사이드카라 **다시 만들어야 바뀐다** |
| 문장 첫 글자 | **문장 첫 글자는 세지 않는다** (녹음이 시작될 때 잘리기 쉽다 — 지금 문장에서는 크리에이터 만 5세 문장 2 "새로운"의 "새" 하나). `analyze_line`에만 있다 — 두 문장을 이은 `analyze`(앱은 쓰지 않는다)는 전과 같다 |
| 문장 게이트 | **쓰지 않는다** (2026-12-03 사용자 확정) — CER은 P-05 다시 말하기(와 남길 녹음 고르기)에만 쓰고, 소리 판정은 자모 개수로만 한다. 예전: 게이트에 걸린 문장은 나온 개수 0. 사이드카는 `retry` · `cer`을 그대로 준다 (다시 만들지 않아도 된다) |
| 위치 | 개수만 센다 — 받아쓰기의 어느 낱말에 그 소리가 있는지는 보지 않는다 (문장 안에서 목표 낱말이 아닌 곳의 소리도, 목표 문장과 많이 다르게 받아써진 글자의 소리도 센다). **이대로 쓴다** — 자리별로 비교하지 않는다 (2026-12-03 사용자 확정 · T-4 ④) |

- 살펴볼 소리는 그대로다 — 모음 사이 ㄹ · 모음 앞 ㅅ·ㅆ · 만 4세는 ㄹ만 · 보조 소리는 판정하지 않는다
- 개수는 "잘 인식됨 / 다르게 인식됨"을 가르는 데만 쓴다 — **서버로 보내지 않고, 보호자 리포트에도 넣지 않는다** (CLAUDE.md 금지사항 9 — 리포트에 점수 · 백분율 금지)

## 수동 테스트 (마이크)

```bash
pip install sounddevice soundfile
python test_sidecar.py --job police --age 5
```

Enter로 녹음 시작, 다시 Enter로 끝. 받아쓰기 · 판정 결과를 바로 보여 준다.
