# kiosk — 마이 드림 보이스 키오스크 앱

Electron(메인=Node) + Vite + React + TypeScript(렌더러).
전체 개요·현재 상태는 [`../README.md`](../README.md), 규칙은 `../CLAUDE.md`, 화면 정의는 `../PAGE_SPEC.md`, 진행 순서는 `../V2_BUILD_CHECKLIST.md`.

> **v2 화면 흐름** (기획 2026-11-16 · 18 · 19 · 20) — `src/`를 v2대로 새로 썼다. v1 화면 흐름 코드는 `../legacy/kiosk-v1/src`에 빼 두었다(참고용).
> 지금은 **구조와 동작만** 있다 — 화면 디자인은 P-00 · P-01 · P-02 · P-02a · P-03 · P-04까지 입혔고(나머지는 입히기 전), 받아쓰기 · 정밀 분석 · 백엔드 서버는 `src/main/mock/`의 가짜가 대신한다. (→ 2026-12-02 PR #2: 받아쓰기 · 소리 판정은 파이썬 사이드카가, 전송은 실제 서버가 한다 — 개발 실행은 가짜 서버로 시작하고 개발용 띠의 서버 스위치로 바꾼다 (2026-12-03) · 설치판은 늘 `kiosk.config.json`대로. 정밀 분석은 아직 없다)
> **2026-12-02 — 목소리 서버 전송 · 리포트 PDF는 키오스크가 · 자모 개수 판정**: B모드에서 문장마다 남긴 녹음(최대 2개)을 서버로 보내고, 보호자 리포트 PDF를 키오스크가 만들어 보내며, 소리 판정을 개수 비율로 바꾸기로 했다. 목소리 전송 · 개수 판정은 **2026-12-03**, 리포트 PDF는 **2026-12-04에 코드에 들어갔다** (모양은 임시 · `../V2_BUILD_CHECKLIST.md` 9 · 10단계 · 아래 '서버 연동 · 기기 보관').

## 실행

```bash
npm run dev
```

```bash
npm run build
```

카메라 사이드카는 따로 빌드한다 (.NET 10 SDK 필요, 키오스크 PC에는 불필요).

```bash
npm run camera:build
```

```bash
npm run camera:test
```

```bash
npm run camera:test:edsdk
```

설치 파일은 `npm run dist` → `dist/`. 받아쓰기 사이드카(`sidecar.exe` + 모델 · 약 640MB)가 같이 들어간다 — `npm run sidecar:build`가 먼저 돈다 (uv 필요 · `sidecar/README.md`).
⚠️ 포터블(`MyDreamVoice-Portable-*.exe`)은 켤 때마다 약 1GB를 임시 폴더에 풀어 못 쓸 정도로 느리다 — 키오스크에는 설치판(Setup)을 쓴다.

| 실행 방식 | 카메라 | 인쇄 (P-07) | 서버 |
| --- | --- | --- | --- |
| `npm run dev` | 가짜 (`MDV_CAMERA`로 바꿈) | 가짜 — 종이를 쓰지 않는다 (`MDV_PRINT`로 바꿈) | **늘 가짜 서버(mock)로 시작한다** — `kiosk.config.json`에 `serverUrl`이 있어도. 진짜 서버로 보내려면 오른쪽 아래 개발용 띠 [펼치기] → [서버: 가짜 — 누르면 진짜로]를 매번 직접 켠다 (진짜 서버는 보호자 메일을 실제로 보낸다). 처음부터 진짜로 띄우려면 `MDV_SERVER=real` (2026-12-03 — 예전: 주소가 있으면 개발 실행도 바로 실제 서버) |
| 설치판 | 실물 R100 (EDSDK) | **실제 인쇄 — P-07에 도착하면 자동으로 나간다** | 늘 `kiosk.config.json`의 `serverUrl` (개발용 띠의 서버 스위치는 듣지 않는다) — 없으면 보내지 않고 실패로 남긴다 (2026-12-02 PR #2 — 예전: mock · API 합의 전 — SPEC T-14) |

## 구조

```
camera-host/             R100 제어 사이드카 (C# · .NET 10 · self-contained exe)
├── Program.cs           stdin/stdout JSON Lines 프로토콜 · 백엔드 선택(--backend)
├── ICamera.cs           백엔드 계약 — FakeCamera / EdsdkCamera
├── FakeCamera.cs        실물 없는 검증용
├── EdsdkCamera.cs       실물 R100 (연결·라이브뷰·촬영·끊김 감지·전원 꺼짐 방지)
├── Edsdk.cs             Canon EDSDK P/Invoke 선언 · 오류 코드 → 안내 문구
├── CameraWorker.cs      카메라 호출 전담 스레드
├── LiveViewServer.cs    라이브뷰 MJPEG (loopback + 토큰)
├── edsdk/               EDSDK.dll · EdsImage.dll (64비트) — ⚠️ 저장소 제외, 직접 넣는다
├── smoke-test.mjs       프로토콜 검증 (가짜 카메라)
└── edsdk-test.mjs       실물 R100 시험
src/
├── main/                메인 프로세스 — 무거운 작업은 전부 여기 (CLAUDE.md 금지사항 2)
│   ├── index.ts         창 생성 · 수명주기 · 미디어 권한 · 라이브뷰 녹화 허용 헤더
│   ├── ipc.ts           IPC 핸들러 등록 · 인쇄 기본값(실제/가짜)
│   ├── camera.ts        사이드카 기동 · 명령 · 복구 · 카메라 로그
│   ├── cameraSelfTest.ts D-01 실카메라 자가진단 (결과 폴더를 바탕화면에)
│   ├── storage.ts       세션 폴더 · 16kHz WAV 작성/삭제 · 사진 · 촬영 영상 저장
│   ├── acoustic.ts      녹음 음향 지표 (크기·무음·음도) · 무음 검사 — 리포트에 넣지 않음
│   ├── cer.ts           글자 단위 CER — P-05 다시 말하기 판단에만 쓴다
│   ├── pdf.ts           printToPDF — 가로 네컷(1844×1240)을 4×6 페이지에 1:1로 (네컷 인쇄용만)
│   ├── reportPdf.ts     보호자 리포트 PDF (2026-12-04) — 숨긴 창에 report.html을 띄워 A4로 printToPDF. 파일로 남기지 않고 바로 보낸다 ·
│   │                    못 만들면(20초 넘음 포함) 던진다 · 점검용 40가지(MDV_REPORT_SAMPLES) · D-01 견본
│   ├── entry.ts         렌더러 페이지 위치 (index.html · report.html)
│   ├── print.ts         pdf-to-printer 사일런트 인쇄
│   ├── server.ts        백엔드로 리포트 보내기 — POST /api/v1/sessions/{sessionId}/complete 하나 (SPEC §6-2)
│   │                    개발 실행은 mock/server.ts로 시작(개발용 띠의 서버 스위치로 진짜) · 설치판은 설정 파일대로(주소가 없으면 실패로 남긴다)
│   │                    서버 계약(2026-12-02)대로 photo(네컷) · pdf(필수) · data · audios(선택 · 최대 2)를 보낸다 —
│   │                    pdf는 보낼 때 reportPdf.ts로 만든다 (2026-12-04 · 못 만들면 보내지 않고 실패 'pdf' · 아래 '서버 연동 · 기기 보관')
│   ├── reportAudio.ts   서버로 보낼 녹음 고르기 — result.json에 적힌 남긴 녹음만 · 문장 순서대로 line_1.wav · line_2.wav (2026-12-03)
│   ├── stt.ts           받아쓰기 사이드카(파이썬 · faster-whisper) 띄우기 · 받아쓰기 · 문장 판정 요청
│   │                    받아쓰기 · 판정은 기기 안에서만 — 사이드카는 녹음 · 받아쓴 글자를 어디로도 보내지 않는다 (외부 STT · 분석 서비스 금지 그대로)
│   ├── analysis.ts      분석 — 문장마다 사이드카에 판정을 맡겨 소리별 관찰 결과를 만든다
│   ├── phoneme.ts       소리 하나의 판정 — 개수 비율(나온 횟수 ÷ 나와야 할 횟수 ≥ 1/2 → 잘 인식됨 · 분모는 두 문장 전체 · 2026-12-03 — 예전: 있다/없다).
│   │                    CER은 쓰지 않는다(다시 말하기에만) · 위치는 보지 않는다(2026-12-03 확정) (SPEC T-4 · sidecar/README.md '판정')
│   ├── retention.ts     B 회차 기기 보관 · 보관 일수 지난 것 자동 삭제 · 못 보낸 리포트 다시 보내기
│   │                    (다시 보내기 때 목소리 녹음은 처음 보낼 때와 같은 규칙(2026-12-03) · 리포트 PDF는 result.json으로 다시 만든다(2026-12-04))
│   ├── admin.ts         D-02 [관리자] — 비밀번호 · 보관 일수 · 저장 폴더 · 남은 용지
│   ├── config.ts        kiosk.config.json (기계 이름 · 서버 주소 · 관리자 비밀번호)
│   ├── settings.ts      관리자 화면에서 바꾸는 값 (userData/settings.json)
│   └── mock/            ⚠️ 가짜 — 나중에 교체될 자리
│       ├── stt.ts       (이제 안 쓴다 — 실제는 main/stt.ts)
│       ├── analysis.ts  (이제 안 쓴다 — 실제는 main/analysis.ts)
│       └── server.ts    백엔드 서버의 대답 흉내 — 개발 실행에서 서버 스위치가 '가짜'일 때 (기본)
├── preload/index.ts     contextBridge → window.api
├── renderer/            Vite + React (Next.js 금지)
│   ├── index.html       키오스크 UI 엔트리
│   ├── report.html      보호자 리포트 PDF의 틀 (2026-12-04 — 숨긴 창에서만 뜬다 · PDF로 굽는 일은 메인 reportPdf.ts)
│   ├── screens/         D-01 · P-00 ~ P-07 · P-02a · M-02 · M-03 (PAGE_SPEC v0.3 번호)
│   ├── components/      화면 틀(Screen) · 디자인 화면 틀(Stage) · [← 뒤로](BackButton) · 색 덩어리(Blob) · DevBar · 이메일 화면 키보드 · 카메라/인쇄/받아쓰기/리포트 PDF 점검 패널
│   ├── audio/           마이크 장치 · PCM 수집 (DSP off) · 재생 · P-05 음성 클립
│   ├── report/          리포트 PDF 틀(reportMain · ReportPage) · P-07 미리보기(ReportPreview) · copy.ts는 A모드 긍정 문구만 — 리포트 문구는 shared/report.ts (2026-12-04)
│   ├── photo/           가로 네컷 합성 1844×1240 · 프레임 미리보기 · 촬영 장면 녹화 · 인쇄 점검표
│   ├── public/          audio/(음성 · 효과음) · frames/(직업 프레임 PNG — 아직 없음) · worklets/
│   ├── store/session.ts 세션 스토어 = 화면 전환의 단일 소스 (순서는 nextScreen() · prevScreen())
│   └── styles/          tokens.css(임시 톤 + 디자인 토큰 --d-*) · app.css(공통) · design.css(디자인 화면 공통 부품) · 화면별 CSS
└── shared/              메인·렌더러 공용
    ├── types.ts         IPC 계약 · 세션 모델 · 서버로 보내는 데이터
    ├── report.ts        보호자 리포트 문구 원본 (2026-12-04 — PDF · P-07 미리보기 · 다시 보내기가 같이 쓴다)
    ├── jobs.ts          직업 4종 · 연령 구간(만 4 · 5 · 6+) · 시나리오 데이터(연령마다 다른 타깃 문장 2개 — 2026-11-24 어절 끊기 없앰) · 녹음 멘트
    └── constants.ts     설치처 · 네컷 규격과 칸 좌표(임시) · 시간 값
```

## 세션 폴더

기본 위치: `./sessions/<YYYYMMDD-HHmmss-xxxx>/`
(`MDV_DATA_DIR` 환경변수로 변경 가능. 설치판에서는 `%APPDATA%\MyDreamVoice\sessions`)

```
audio/   01_police.wav · 02_police.wav     16kHz 모노 16bit — 타깃 문장 순번
         (01-2_police.wav                  만 4세 어절 순번 — 2026-11-24 어절 끊기를 없애 지금은 안 생긴다)
         01_police_retry.wav               다시 말한 녹음 (판단 직후 안 쓰는 쪽을 지운다)
         → 서버로 가는 것: 문장마다 남은 1개(인식이 더 잘된 쪽) — 최대 2개 · multipart audios · 파일 이름 line_1.wav · line_2.wav
           남은 녹음이 없는 문장은 뺀다 · 버린 녹음은 보내지 않는다 (2026-12-02 결정 — 예전: 녹음은 서버로 보내지 않는다)
           2026-12-03 구현: 이 폴더를 훑지 않고 result.json에 적힌 남긴 녹음만 보낸다 (main/reportAudio.ts —
           PR #5는 이 폴더의 .wav를 전부, 원래 이름으로 보냈다). 못 읽은 녹음만 빼고 나머지는 보낸다
photo/   cut_01.jpg ... cut_04.jpg         카메라 원본 (서버로 보내지 않는다)
video/   capture.webm                      촬영 장면 영상 (P-07 재생용 — 서버로 보내지 않는다)
output/  fourcut.png · photo_4x6.pdf       가로 네컷(서버로는 JPEG로 바꿔 photo로) · 인쇄용 PDF
         (보호자 리포트 PDF는 여기에 없다 — 파일로 남기지 않고 보낼 때마다 만든다 · 2026-12-04)
result.json                                B · 분석 결과 — 나이 · 직업 · 문장 · 받아쓰기 · 관찰 결과 · 체험 시간(초) · 이메일 · 전송 상태 (리포트 문구 없음)
```

체험이 끝나면(M-03) 폴더째 지운다 (→ 2026-12-02: 폴더째 지우는 것은 A와 중간에 그만둔 B뿐이다. 분석까지 끝난 B 회차는 `photo/` · `video/` · 인쇄용 PDF만 지우고 목소리 · 네컷 · `result.json`을 보관 일수(기본 3일)까지 둔다 — 아래 '서버 연동 · 기기 보관'). D-01에서 만든 `dev-…` 폴더는 지우지 않는다.

체험 도중 앱이 꺼지면 그 폴더를 기억하는 곳이 없으므로, **설치판은 앱을 켤 때 · 새 체험을 시작할 때(P-00) · 1시간 간격으로 끝까지 못 간 손님 회차를 지운다**
(`main/retention.ts`). 개발 실행(`./sessions`)은 뽑아 본 결과물을 남겨 두려고 지우지 않는다.
그래서 앱은 하나만 뜬다 — 두 번째 실행은 바로 꺼진다.

D-01의 DSP 비교 녹음은 파일명에 `_dsp-ns-ec-agc` 접미사가 붙는다.
본 플로우(P-05)는 DSP를 전부 끄므로 접미사가 없다.

## 카메라

R100은 UVC가 아니라 `getUserMedia`에 잡히지 않는다. 사이드카가 EDSDK로 제어하고,
라이브뷰는 `http://127.0.0.1:<port>/live/<token>` MJPEG를 `<img>`로 받는다.

백엔드는 두 가지다 (`MDV_CAMERA`로 덮어쓸 수 있다).

| 실행 방식 | 기본 백엔드 |
| --- | --- |
| `npm run dev` | `fake` — 화면에 "가짜 카메라"와 `FAKE CAMERA`가 표시된다 |
| 설치판 (`npm run dist`) | `edsdk` — 실물 R100. `camera-host/edsdk/`에 DLL이 있어야 한다 |

키오스크에서 실물 촬영까지 확인했다 (2026-11 · v1 화면 흐름으로). 라이브뷰 크기·셔터 지연·장시간 동작은 자가진단 결과로 확인 중 (SPEC T-11).
EDSDK DLL은 Canon 이용약관상 앱 패키지에만 포함하고 단독 배포하지 않는다.

D-01 `②-B` 패널에서 연결 · 라이브뷰 · 테스트 촬영 · USB 분리 흉내(가짜 카메라), 그리고
**[실카메라 자가진단]** (연결 → 라이브뷰 측정 → 4컷 촬영 → 결과 폴더)을 실행할 수 있다.
카메라 로그는 `%APPDATA%\MyDreamVoice\logs\camera-YYYYMMDD.log`.

**촬영 장면 녹화 (P-06)** — 라이브뷰 `<img>`를 캔버스에 그려 `MediaRecorder`로 webm을 만든다 (`photo/recordLiveView.ts`).
라이브뷰는 앱 화면과 출처가 달라, 메인이 그 주소의 응답에만 허용 헤더를 붙인다 (`main/index.ts`).
녹화는 덤이다 — 실패하면 영상 없이 촬영을 그대로 진행한다. ⚠️ 실물 R100 라이브뷰에서는 아직 확인하지 못했다.

## 네컷 · 인쇄

네컷은 **가로 1844×1240** 으로 합성한다 (`photo/composeFourCut.ts` — 규격 SPEC §4-1). DP-DS620의 `(6x4)` 페이지(6.15×4.13in 가로)와 같아
PDF에 **돌리지 않고 1:1로** 얹는다 (`main/pdf.ts`). 사일런트 인쇄는 PDF를 확대 없이 용지 왼쪽 위부터 얹고(SumatraPDF `noscale`),
`(6x4)` 용지와 `landscape`를 지정한다. 드라이버의 기본 용지와 방향은 이 인쇄에 영향을 주지 않는다.

- 사진 칸 4개 · 오른쪽 띠 좌표는 `shared/constants.ts`의 `FOURCUT` — **임시값**이다. 디자이너의 칸 좌표가 오면 여기만 바꾼다
- 직업 프레임 PNG는 `src/renderer/public/frames/<jobId>.png` 에 넣는다 (없으면 PLACEHOLDER 프레임 — `public/frames/README.md`)
- P-07은 **USB로 꽂힌 프린터**를 고른다 (없으면 기본 프린터 · PDF 저장 같은 가상 프린터는 제외). 고른 프린터가 꺼져 있거나 인쇄 요청이 30초 안에 끝나지 않으면 인쇄 실패(M-02)로 본다
- 인쇄 "완료"는 프린터 큐에 넣은 뒤 9초(임시) 기다린 것이다 — 용지 · 리본이 떨어진 것은 아직 잡지 못한다
- **남은 용지** (2026-12-03) — 프린터에서 읽지 않고 **앱이 센다**: 인쇄 요청이 성공할 때마다 `main/print.ts`가 1장씩 뺀다 (USB 프린터만 · 가짜 인쇄는 빼지 않음). `settings.json`의 `paperLeft` — 관리자 화면(D-02)의 [새 롤 끼움] · [장수 고치기]로 맞춘다 · 한 번도 맞추지 않았으면 "모름"이고 세지 않는다 (PAGE_SPEC D-02)
- D-01 인쇄 점검 패널에서 `(6x4)` 용지를 확인하고, 크기 점검표를 네컷과 같은 경로로 뽑아볼 수 있다
- ⚠️ 가로 네컷은 **실물 인쇄로 아직 확인하지 못했다** — 키오스크에서 점검표부터 뽑아 본다

## 서버 연동 · 기기 보관 (2026-12-02)

키오스크가 쓰는 서버 API는 **하나**다 — `POST {serverUrl}/api/v1/sessions/{sessionId}/complete` (SPEC §6). 서버 세션 열기 · 닫기는 없다. B모드에서만 쓴다 (A모드는 아무것도 보내지 않는다).

**요청 모양 — 서버 API 설명 기준 (2026-12-04 다시 확인 · multipart/form-data)**

| 칸 | 필수 | 내용 | 지금 코드 (2026-12-04) |
| --- | --- | --- | --- |
| `photo` | 필수 | 네컷 JPEG (`photo.jpg`) | 보낸다 |
| `pdf` | 필수 (2026-12-02 추가) | 보호자 리포트 PDF — **키오스크가 만든다** (예전: 서버가 만든다) | 보낸다 (`report.pdf` · `main/reportPdf.ts` — 예전: 빈 0바이트 자리 표시). 못 만들면 요청 자체를 보내지 않고 실패(`pdf`)로 남긴다 |
| `data` | 필수 | JSON 글자 — `email`(없으면 서버가 메일을 보내지 않음) · `age`(4 · 5 · 6) · `job` · `createdAt`(현지 시각 · 시간대 표시 없음) · `durationSeconds`(체험 시간 · 초) · `lines` · `observations[{sound: "ㄹ" · "ㅅ", result: recognized · different}]` | 보낸다 (2026-12-04 — 예전: `ageGroup` · `word` · `allSkipped` · `positiveMessage`도) |
| `audios` | 선택 · 최대 2 | 남긴 녹음 WAV — 파일 이름 `line_1.wav` · `line_2.wav` · 발화가 없으면 생략 | 보낸다 — `result.json`에 적힌 남긴 녹음만 (`main/reportAudio.ts`) |

- 응답은 `{ sessionId, alreadyProcessed }` — 같은 회차를 다시 보내도 서버가 한 번만 처리하고 200을 준다 (2026-12-04 — 예전: `{ sessionId, emailSent }`). `POST /api/v1/sessions` · `GET /api/v1/sessions/{sessionId}/photo`는 서버 API 설명에서 빠졌다 (키오스크는 부른 적이 없다).
- 확인한 것: 2026-12-03 개발 서버로 네컷 · 녹음 + 빈 `pdf`를 허락받고 한 번 보내 성공 · 2026-12-04 내 PC 안의 시험용 서버로 진짜 PDF · 다시 보내기(옛 기록 포함) · PDF 실패 · 분석 다시 하기까지. **진짜 리포트 PDF는 2026-12-04에 개발 서버로 보내 성공했다(허락받음 · 200 · 메일 도착은 사용자 확인 중)** · ⚠️ 개발 서버 앞단이 **요청 전체 약 1MB**까지만 받는다(넘으면 413 — 첫 시도 1.5MB가 막혀 PDF를 0.4~0.5MB로 줄이고 다시 보냈다) → 실제 회차는 네컷 · 녹음 2개 · PDF를 합쳐 1.0~1.3MB라 **백엔드가 한도를 올려야 한다** (10-9).
- 리포트 PDF: A4 2쪽 · 약 0.6MB · 개발 PC에서 1개에 약 1초 (40가지 모두 2쪽 · 넘침 없음). PDF 만드는 시간은 15초 전송 제한에 넣지 않는다 (따로 20초).
- 서버가 다른 주소로 넘기면(3xx) 따라가지 않고 실패로 본다 (2026-12-03).
- **확인 필요 (백엔드 담당)**: (`ageGroup` · `sound` 표기 · 빈 `pdf`는 2026-12-04에 풀렸다 — 서버의 새 칸에 맞췄고 빈 PDF는 보내지 않는다 · `reportText`는 보내지도 `result.json`에 남기지도 않는다) 서버가 목소리를 1달 뒤 실제로 지우는지 (2026-12-02 — 보관은 문의 대응 · 리포트 내용 확인 목적 · 1달로 정해 동의 문구에 넣었다 · 임시 · 법무 · SPEC T-7).
- 서버는 받은 것을 저장소에 올리고(서버 API 설명: "Drive 업로드") 보호자에게 메일을 보낸다. 목소리는 **보관만** 한다 — 서버에서 분석하지 않는다.

| 언제 | 하는 일 | 코드 |
| --- | --- | --- |
| P-00 시작 | 회차 번호(`sessionId` — `kiosk1-날짜-시각-난수`)를 만든다. 서버에 알리지 않는다 | `storage.beginSession` |
| P-02a [맞아요] | **서버를 부르지 않는다** — 이메일을 회차에 붙여 둔다 | `P02aGuardianLink` |
| P-07 분석 직후 | 분석 결과를 회차 폴더 `result.json`에 남기고 → 리포트 PDF를 만들어 → 네컷 + PDF + 데이터(이메일 포함) + 남긴 녹음을 complete로 전송 (15초 · 실패해도 화면에 안 띄움 · 인쇄는 그대로). PDF를 못 만들면 보내지 않고 실패로 남긴다. 분석이 실패하면 인쇄하면서 한 번 더 분석하고, 또 안 되면 보내지 않는다 (2026-12-04) | `retention.saveResult` · `reportPdf.renderReportPdf` · `server.sendReport` |
| M-03이 닫힐 때 | 개별 사진 · 촬영 영상 · 인쇄용 PDF 삭제. B는 목소리 · 네컷 · result.json을 **보관 일수(기본 3일)** 까지 남긴다 (기기 보관은 2026-12-02 목소리 서버 전송 결정 뒤에도 그대로다 — 서버로 보낸 녹음도 기기에서는 보관 일수 뒤에 지운다) | `storage.finishSession` |
| 뒤에서 | 보관 일수 지난 회차 삭제 (앱을 켤 때 · 새 손님 · 1시간 간격 — 2026-12-03) · 못 보낸 리포트 다시 보내기 (앱을 켜고 2분 뒤 · 하루 간격) | `retention.ts` |

서버 주소 · 기계 이름 · 관리자 비밀번호는 `kiosk.config.json` (`kiosk.config.example.json` 참고 — 설치 폴더 또는 앱 데이터 폴더). **주소와 비밀번호는 저장소에 올리지 않는다.**

### 서버로 보내는 것 · 막는 것 (2026-12-02 고침)

- **보내는 것 (B모드 P-07 요청 한 번)**: 네컷 이미지 · 보호자 리포트 PDF(리포트 문구는 이 안에만 들어간다 — 2026-12-04 구현) · 관찰 데이터(체험 시간(초)은 2026-12-04에 새로 — 동의 문구는 나중에) · 보호자가 직접 입력한 이메일 · 남긴 목소리 녹음(문장마다 인식이 더 잘된 1개 · 최대 2개 — 2026-12-03 구현).
- **보내지 않는 것**: 개별 사진 4장 · 촬영 장면 영상 · 받아쓴 글자 · 점수(인식률 · CER) · 버린 녹음 (2026-12-02 사용자 확인 — 점수는 보내지 않는다). 자모 개수(판정용 숫자)도 보내지 않는다. 리포트 문구(`reportText`)도 `data`에 싣지 않는다 (2026-12-03) · `result.json`에도 남기지 않는다 (2026-12-04).
- 받아쓰기 · 분석은 기기 안에서만 한다 — 음성을 외부 STT · 분석 서비스로 보내지 않는다 (CLAUDE.md 금지사항 3 · 4).
- (예전 원칙: "원본 WAV는 기기 밖으로 나가지 않는다 · 서버로 보내는 것은 관찰 데이터 · 리포트 문구 · 네컷 이미지뿐" — 2026-12-02에 남긴 녹음과 리포트 PDF가 더해졌다.)

**코드가 막는 방식 (2026-12-04)** — `main/server.ts`에는 길이 둘이고, 같은 `data`(`buildReportData`)를 쓴다.

- **실제 서버로 보낼 때** (`sendReportHttp` — 설치판에 `serverUrl`이 있을 때 · 개발 실행은 서버 스위치가 '진짜'일 때): 허용한 항목만 하나씩 골라 `data`를 짜고(`email` · `age` · `job` · `createdAt` · `durationSeconds` · `lines` · `observations`), 네컷은 메인이 세션 폴더의 합성본만 읽어 `photo`로, 녹음은 `result.json`에 적힌 남긴 것만 골라 `audios`로(`reportAudio.ts` — 최대 2개 · `line_N.wav`), `pdf`는 그때 만든 리포트를 붙인다. 받아쓴 글자 · 인식률 · 버린 녹음 · 사진 · 영상을 담는 코드가 없다.
- **가짜 서버로 보낼 때** (`sendReportMock` → `mock/server.ts` — 개발 실행에서 서버 스위치가 '가짜'일 때 · 기본): 진짜와 같은 네컷 · PDF · `data`를 만들어 보고 크기만 알린다.
- **두 길 모두** 마지막으로 `data`(이메일 칸은 빼고)에 금지한 이름의 필드(`wav` · `transcript` · `cer` · `score` · `photos` · `captureVideo` 등)나 파일 경로(.wav · .webm · .jpg · .pdf …)가 섞여 있으면 보내지 않는다 (`assertSendable` — 2026-12-04부터 두 길 모두 · 예전: 가짜 서버 길에서만. 이름 · 확장자 검사다 — 문구 안의 내용까지 읽어 가리지는 않는다).

(2026-12-02 — 예전 설명: "요청 타입에 녹음 · 사진 · 영상 · 받아쓴 글자 · 인식률 · 이메일 자리가 아예 없고 … 그런 이름의 필드나 파일 경로가 섞여 있으면 보내지 않는다 · 백엔드 API가 정해지면 `Backend` 자리(`mock/server.ts`)를 HTTP 구현으로 바꾼다 · 주소 · 인증 키 환경 변수도 그때 정한다". PR #2에서 HTTP 구현이 따로 들어오면서 이메일은 `data`에 실리게 됐고, 검사는 가짜 서버 길에만 남았다 (→ 2026-12-04 두 길 모두). 주소는 `kiosk.config.json`의 `serverUrl`이다.)

"남긴 녹음만 · 최대 2개 · `line_N.wav`"는 다시 보내기(보관분)에도 같은 코드로 지킨다 (2026-12-03 · 예전 보관 폴더의 회차는 그 폴더에서 찾는다). 리포트 PDF는 다시 보낼 때 `result.json`(나이 · 직업 · 관찰 결과 · 체험한 날)으로 **다시 만든다** — 기기에 PDF를 남기지 않는다 (2026-12-04 · `../V2_BUILD_CHECKLIST.md` 10단계).

## 개발용 장치

- 시작 화면이 **D-01[하드웨어 체크]** 다 (운영 빌드에서는 P-00).
- 오른쪽 아래 **DevBar** ([펼치기])
  - 화면 이동 — 흐름 중간으로 건너뛰면 세션 · 모드 · 직업 · 연령을 개발용 기본값으로 채운다
  - **MOCK 분석** (실제 분석은 이 값을 무시한다) — 랜덤 · 전부 잘 인식됨 · 일부 다르게 인식됨 · 전부 판단 보류 · 분석 실패
  - **받아쓰기** — 실제(사이드카 · 기본) · 직접 고르기(P-05에 [통과] [실패] [무음] 버튼)
  - **MOCK 서버** — 연결됨 · 끊김 (P-07 전송 실패 확인)
  - **인쇄** — 실제 · 가짜
- 화면 안의 점선 띠(**개발용 · …**)는 손님 화면에는 없는 조작이다 (P-05 받아쓰기 [통과] [실패] [무음] 등). P-02a는 아무 이메일이나 넣고 [맞아요]를 누르면 서버를 부르지 않고 이메일을 회차에 붙인다 (2026-12-02) (2026-11-24 카카오 로그인 없앰 — [카카오 로그인 완료 흉내] 띠도 빠졌다).
- **보호자 리포트 PDF 확인** (2026-12-04) — D-01의 "보호자 리포트 PDF 확인" 패널(개발 실행만): 직업 · 나이 · 소리 결과를 골라 한 장 만들어 연다. 40가지 전부는 환경변수 `MDV_REPORT_SAMPLES=폴더`로 앱을 켠다. 둘 다 서버로 보내지 않는다
- ⚠️ DevBar · 개발용 띠 · D-01을 운영 빌드에서 숨기는 처리는 아직 없다.
