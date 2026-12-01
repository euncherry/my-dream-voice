# 마이 드림 보이스 — STT Sidecar

Electron 키오스크가 spawn하는 Python 프로세스. stdin/stdout으로 통신하며 아이의 발화를 받아 음소 판정 결과를 반환한다.

## 요구사항

- Python 3.10+
- faster-whisper (`pip install faster-whisper`)

## 설치

```bash
pip install -r requirements.txt
```

## 실행

Electron main 프로세스가 자동으로 spawn한다. 직접 실행 시:

```bash
echo "/tmp/audio.wav|경찰관|만5세" | python sidecar.py
```

## 프로토콜

**stdin** (줄바꿈 구분):
```
{오디오 절대경로}|{직업}|{연령}
```

**stdout** (JSON 한 줄):
```json
{
  "retry": false,
  "text": "저기 수상한 사람 발견 꼼짝 마라 손 들어",
  "phonemes": {
    "모음사이ㄹ": true,
    "다른모음앞ㅅㅆ": true,
    "받침ㄹ": true
  }
}
```

- `retry: true` → 소음·무발화·엉뚱한 말. Electron에서 재시도 안내
- `retry: false` → 판정 완료. `phonemes` 결과 유효

## 직업 / 연령 조합

| 직업 | 연령 |
|------|------|
| 경찰관, 의사, 가수, 로봇개발자, 우주비행사, 크리에이터 | 만4세, 만5세, 만6세이상 |

## 음소 판정 항목

| 항목 | 설명 |
|------|------|
| `모음사이ㄹ` | 모음과 모음 사이의 ㄹ 발음 (예: 사람, 소리) |
| `받침ㄹ` | 받침으로 쓰이는 ㄹ 발음 (예: 발견, 출발) |
| `ㅣ앞ㅅㅆ` | ㅣ 모음 앞의 ㅅ/ㅆ 발음 (예: 시작, 시스템) |
| `다른모음앞ㅅㅆ` | 그 외 모음 앞의 ㅅ/ㅆ 발음 (예: 수상한, 소리) |

직업·연령에 따라 판정 항목 조합이 다르다. 해당 없는 항목은 결과에 포함되지 않는다.

## 판정 로직

1. **VAD 필터** — 소음·무음 구간 제거 후 전사
2. **문장 게이트** — 목표 문장과 자모 레벨 유사도 0.3 미만이면 `retry: true`
3. **음소 판정** — 대상 단어가 Whisper 출력에 포함되면 `true`, 아니면 `false`

## 테스트

```bash
python test_sidecar.py                           # 기본값: 경찰관 / 만5세
python test_sidecar.py --job 의사 --age 만6세이상
```

Enter로 녹음 시작, 다시 Enter로 종료. 판정 결과 즉시 출력.

테스트용 추가 의존성:
```bash
pip install sounddevice soundfile
```

## Windows 배포 빌드

미니 PC(Windows)에서 1회 실행:

```bash
pip install pyinstaller
pyinstaller --onefile sidecar.py
# dist/sidecar.exe 생성됨
```

생성된 `sidecar.exe`를 `kiosk/` 폴더에 복사.
