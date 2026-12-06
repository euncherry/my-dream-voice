"""
마이 드림 보이스 — STT 사이드카
Electron(main.js)이 spawn 후 stdin/stdout으로 통신.

프로토콜:
  stdout : {"ready": true}  — 모델 로드 완료 후 한 번
  stdin  : "<id>|stt|<wavPath>|<targetText>"
         : "<id>|analyze|<job>|<age>|<transcript>"              (두 문장을 이은 받아쓰기)
         : "<id>|analyze_line|<job>|<age>|<0·1>|<transcript>"    (문장 하나 — 앱은 이것을 쓴다)
  stdout : {"id": <id>, "cmd": "stt",     "silent": bool, "transcript": str, "elapsedMs": int, "avgConfidence": float, "lowConfidence": bool}
         : {"id": <id>, "cmd": "analyze", "retry": bool, "cer": float, "phonemes": {...}, "text": str}
           phonemes = {"모음사이ㄹ": {"detected": 나온 개수, "expected": 나와야 할 개수}, ...}  (2026-12-02 PR #5 — 개수)
           expected는 **비교한 문장 기준**이다: analyze는 두 문장 전체, analyze_line은 그 문장 하나 (2026-12-03)

  직업: police / singer(아이돌) / astronaut / creator   (2026-12-02 의사 · 로봇개발자 뺌)
  연령: 4 / 5 / 6+

실행 방식 (2026-12-02 — 앱에 같이 넣는다 · sidecar/README.md "빌드"):
  설치판 : PyInstaller로 묶은 sidecar.exe (파이썬 · faster-whisper 포함) + 옆의 models/faster-whisper-small
           → 키오스크 PC에 파이썬 · 인터넷이 없어도 돈다
  개발   : python sidecar.py (models/ 폴더가 있으면 그것을, 없으면 예전처럼 Hugging Face에서 받는다)

모델을 찾는 순서: 환경 변수 MDV_WHISPER_MODEL(폴더) → 실행 파일(또는 이 파일) 옆 models/faster-whisper-small → 이름 "small"(받기)
"""

import os
import re
import sys
import json
import time
from pathlib import Path

MODEL_SIZE = "small"
MODEL_DIR_NAME = "faster-whisper-small"
COMPUTE_TYPE = "int8"
CER_RETRY_THRESHOLD = 0.55      # 이 초과면 엉뚱한 말 → retry
NO_SPEECH_THRESHOLD = 0.6       # no_speech_prob 이 이상이면 silent
CONFIDENCE_LOW_THRESHOLD = 0.5  # 단어 평균 신뢰도 이 미만이면 low_confidence

# ── 직업 × 연령별 판정 기준 ─────────────────────────────────────────
# sentences: CER 게이트용 목표 문장
# 모음사이ㄹ / 다른모음앞ㅅㅆ: 체크할 음소 타입 (값은 미사용 — 자모 분해로 대체)
# 2026-12-02 확정 문장 표대로: 판정은 "모음 사이 ㄹ" · "모음 앞 ㅅ·ㅆ" 두 가지뿐이다.
#   받침ㄹ · ㅣ앞ㅅㅆ는 표에서 "보조 소리 (판정 안 함)"라 뺐다 (체커 함수는 남겨 둠). 만 4세는 ㅅ·ㅆ를 판정하지 않는다.
PHONEME_CHECK: dict = {
    "police": {
        "4": {
            "sentences": ["도둑 잡으러 출동", "우리가 도와줄게요"],
            "모음사이ㄹ": [],
        },
        "5": {
            "sentences": ["저기 수상한 사람 발견", "꼼짝 마라 손 들어"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
        },
        "6+": {
            "sentences": ["본부 수상한 사람을 발견했다", "꼼짝 마라 두 손 위로 올려"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
        },
    },
    "singer": {
        "4": {
            "sentences": ["여러분 사랑해요", "같이 노래해요"],
            "모음사이ㄹ": [],
        },
        "5": {
            "sentences": ["여러분 오래 기다리셨죠", "그럼 새 노래 소개할게요"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
        },
        "6+": {
            "sentences": ["여러분 준비됐나요", "그럼 소리 크게 질러 주세요"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
        },
    },
    "astronaut": {
        "4": {
            "sentences": ["우주로 날아가자", "별나라로 출발"],
            "모음사이ㄹ": [],
        },
        "5": {
            "sentences": ["우주선 발사 준비 끝", "별을 찾으러 우주로 출발"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
        },
        "6+": {
            "sentences": ["시스템 정상 우주 여행 시작", "신비로운 별을 찾으러 가자"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
        },
    },
    "creator": {
        "4": {
            "sentences": ["여러분 반가워요", "그럼 영상 시작할게요"],
            "모음사이ㄹ": [],
        },
        "5": {
            "sentences": ["안녕하세요 여러분", "새로운 영상이 나왔어요"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
        },
        "6+": {
            "sentences": ["여러분 새로운 영상이 나왔어요", "구독이랑 좋아요 부탁해요"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
        },
    },
}
# ────────────────────────────────────────────────────────────────────

VOWELS = set("ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ")
CONS   = set("ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ")


def decompose_jamo(text: str) -> str:
    cho  = list("ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ")
    jung = list("ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ")
    jong = ["","ㄱ","ㄲ","ㄳ","ㄴ","ㄵ","ㄶ","ㄷ","ㄹ","ㄺ","ㄻ","ㄼ",
            "ㄽ","ㄾ","ㄿ","ㅀ","ㅁ","ㅂ","ㅄ","ㅅ","ㅆ","ㅇ","ㅈ","ㅊ","ㅋ","ㅌ","ㅍ","ㅎ"]
    result = []
    for ch in text:
        code = ord(ch) - 0xAC00
        if 0 <= code <= 11171:
            result.append(cho[code // 588])
            result.append(jung[(code % 588) // 28])
            if code % 28:
                result.append(jong[code % 28])
        else:
            result.append(ch)
    return "".join(result)


# ── ② CER (Character Error Rate) ────────────────────────────────────

def _edit_distance(a: str, b: str) -> int:
    m, n = len(a), len(b)
    dp = list(range(n + 1))
    for i in range(1, m + 1):
        prev, dp[0] = dp[0], i
        for j in range(1, n + 1):
            temp = dp[j]
            dp[j] = prev if a[i - 1] == b[j - 1] else 1 + min(prev, dp[j], dp[j - 1])
            prev = temp
    return dp[n]


def cer(target: str, transcribed: str) -> float:
    """음절 단위 CER — 공백·문장부호 무시."""
    # 받아쓰기에는 마침표 · 쉼표가 붙어 온다("꼼짝마라. 손들어.") — 글자 · 숫자만 남기고 비교한다
    # (공백만 빼던 때는 문장부호가 오류로 세어져 CER이 실제보다 높게 나왔다)
    t = re.sub(r'[\W_]+', '', target)
    r = re.sub(r'[\W_]+', '', transcribed)
    if not t:
        return 0.0
    return _edit_distance(t, r) / len(t)


# ── ③ 자모 분해 음소 체크 ────────────────────────────────────────────

def count_intervocalic_rieul(text: str) -> int:
    """모음사이ㄹ: ㄹ 앞뒤가 둘 다 모음인 경우의 수."""
    j = decompose_jamo(text)
    count = 0
    for i in range(1, len(j) - 1):
        if j[i] == 'ㄹ' and j[i - 1] in VOWELS and j[i + 1] in VOWELS:
            count += 1
    return count


def count_coda_rieul(text: str) -> int:
    """받침ㄹ: ㄹ 다음이 자음이거나 단어 끝인 경우의 수."""
    j = decompose_jamo(text)
    count = 0
    for i in range(len(j) - 1):
        if j[i] == 'ㄹ' and j[i + 1] in CONS:
            count += 1
    if j and j[-1] == 'ㄹ':
        count += 1
    return count


def count_siot_before_non_i(text: str) -> int:
    """다른모음앞ㅅㅆ: ㅅ 다음이 ㅣ 아닌 모음인 경우의 수.

    2026-12-03 사용자 확정: ㅆ은 세지 않는다 — "사람"을 "싸람"으로 받아썼으면 다르게 본 것이다.
    (ㅆ도 같이 세던 때는 "수상한 싸람" · "쏜 들어"가 만점이었다.) ㅆ이 맞는 곳은 SSANG_OK뿐이다."""
    j = decompose_jamo(text)
    count = 0
    for i in range(len(j) - 1):
        if j[i] == 'ㅅ' and j[i + 1] in VOWELS and j[i + 1] != 'ㅣ':
            count += 1
    return count


def count_siot_before_i(text: str) -> int:
    """ㅣ앞ㅅㅆ: ㅅ/ㅆ 다음이 ㅣ인 경우의 수."""
    j = decompose_jamo(text)
    count = 0
    for i in range(len(j) - 1):
        if j[i] in ('ㅅ', 'ㅆ') and j[i + 1] == 'ㅣ':
            count += 1
    return count


# 글자는 ㅅ인데 소리는 ㅆ인 낱말 — 받아쓰기가 글자대로 적든 소리대로 적든 맞다: 발사[발싸] (우주비행사 만 5세 문장 1).
# {목표 문장에 든 낱말: (소리대로 적힌 글자, 맞는 글자)} — 그 낱말이 든 문장에서만 바꿔 놓고 센다.
# 낱말 통째("발싸")가 아니라 글자 하나("싸")로 본다 — 앞 글자를 다르게 적어도("바싸") 사[싸]는 맞게 말한 것이다.
# 24문장에서 ㅅ이 ㅆ으로 소리 나는 살펴볼 글자는 이것 하나다 (2026-12-03 사용자 확정 · 기획자 판정 규칙과 같다)
SSANG_OK = {"발사": ("싸", "사")}


COUNT_CHECKERS = {
    "모음사이ㄹ":    count_intervocalic_rieul,
    "받침ㄹ":        count_coda_rieul,
    "다른모음앞ㅅㅆ": count_siot_before_non_i,
    "ㅣ앞ㅅㅆ":      count_siot_before_i,
}


def _jamo_check(config: dict, text: str, sentences: list[str]) -> dict:
    """config의 음소 타입 키에 대해 자모 분해로 개수 판정.
    expected = 비교한 문장(sentences) 기준, detected = transcript 기준.

    2026-12-03: expected를 config의 두 문장 전체가 아니라 **지금 비교하는 문장**으로 센다 — analyze(두 문장을 이은 받아쓰기)는
    전과 같고, analyze_line(문장 하나)은 그 문장에 나와야 할 개수만 센다. 문장 하나의 받아쓰기를 두 문장 전체의 개수와
    비교하면, 완벽하게 말해도 비율이 모자라 '다르게 인식됨'이 된다.

    2026-12-03: **글자만 남기고 센다** (공백 · 문장부호를 뺀다 — cer()와 같은 정리). 세는 규칙은 앞뒤 글자를 보는데,
    받아쓰기가 "꼼짝 마 라, 손 들어"처럼 띄어 오면 글자는 다 맞아도(CER 0) '마'와 '라' 사이의 공백 때문에
    모음 사이 ㄹ이 0개로 세어졌다. 목표 문장 쪽도 같은 정리를 한다 — 지금 문장 표의 나와야 할 개수는 그대로다."""
    letters_only = lambda s: re.sub(r'[\W_]+', '', s)
    heard = letters_only(text)
    wanted = letters_only(" ".join(sentences))
    for word, (as_sounded, as_written) in SSANG_OK.items():
        if word in wanted:
            heard = heard.replace(as_sounded, as_written)

    # 2026-12-03 — **문장 첫 글자는 세지 않는다** (기획자 판정 규칙): 녹음이 시작될 때 첫 글자가 잘리기 쉬워 소리와 상관없이
    # 다르게 나올 수 있다. 첫 글자가 세는 소리인 문장(지금은 크리에이터 만 5세 "새로운 영상이 나왔어요"의 '새' 하나)에서만
    # 목표 문장 · 받아쓰기 양쪽의 첫 글자를 빼고 센다. 다른 문장은 첫 글자를 빼지 않는다 (첫 낱말을 빠뜨리고 말하면
    # 받아쓰기의 첫 글자가 목표 글자일 수 있다 — "수상한 사람 발견"). 모음 사이 ㄹ은 앞 글자가 있어야 하므로 해당 없음.
    # 두 문장을 이은 analyze(앱은 쓰지 않는다)는 둘째 문장의 시작을 알 수 없어 빼지 않는다
    def counts(ptype: str) -> dict:
        check = COUNT_CHECKERS[ptype]
        skip = 1 if len(sentences) == 1 and check(wanted[:1]) else 0
        return {"detected": check(heard[skip:]), "expected": check(wanted[skip:])}

    return {
        ptype: counts(ptype)
        for ptype in config
        if ptype != "sentences" and ptype in COUNT_CHECKERS
    }


# ── judge ────────────────────────────────────────────────────────────

def judge(text: str, job: str, age: str, line: int | None = None) -> dict:
    """
    line을 주면(0 또는 1) 그 문장 하나의 받아쓰기로 본다 — CER을 그 문장과만 비교한다 (2026-12-02).
    안 주면 예전처럼 두 문장을 이은 것과 비교한다. 앱은 문장마다 따로 부른다(analysis.ts): 한 문장만 받아써진 회차를
    두 문장 전체와 비교하면 CER이 0.5 안팎이 되어, 잘 말한 문장까지 '다르게 인식됨'이 됐기 때문이다
    (CER은 2026-12-03부터 소리 판정에 쓰지 않는다 — 지금은 문장별 개수 · 상한 · 첫 글자 빼기 때문에 문장마다 부른다).
    """
    config = PHONEME_CHECK.get(job, {}).get(age)
    if not config:
        return {"retry": False, "cer": 0.0, "phonemes": {}, "text": text,
                "warn": f"unknown job/age: {job}/{age}"}

    sentences = config["sentences"]
    if line is not None:
        if not 0 <= line < len(sentences):
            raise ValueError(f"line {line} out of range")
        sentences = [sentences[line]]

    # ① CER 게이트 — 목표 문장과 너무 다르면 retry (2026-12-03: 앱은 소리 판정에 쓰지 않는다 — 로그에만)
    target_sentence = " ".join(sentences)
    c = cer(target_sentence, text)

    # ② 자모 분해 — retry 여부와 무관하게 항상 실행
    #    retry=True일 때도 phonemes를 반환해 analysis.ts가 활용할 수 있게 함 (개선 8)
    phonemes = _jamo_check(config, text, sentences)

    return {"retry": c > CER_RETRY_THRESHOLD, "cer": round(c, 3), "phonemes": phonemes, "text": text}


# ── main ─────────────────────────────────────────────────────────────

def use_utf8_io() -> None:
    """
    stdin · stdout을 UTF-8로 고정한다.
    한국어 Windows에서 파이프의 기본 인코딩은 cp949라, 그대로 두면 Electron(UTF-8)이 보낸 목표 문장 · 한글 경로와
    여기서 내보내는 받아쓰기(JSON, ensure_ascii=False)가 깨진다. PyInstaller로 묶은 exe도 같다.
    """
    # ⚠️ stdin에서 한 줄이라도 읽기 전에 불러야 한다. 묶은 exe는 PYTHONUTF8 · PYTHONIOENCODING 환경 변수를 무시하므로
    #    (PyInstaller) 여기서 직접 맞추는 것이 기준이다. 빌드할 때 --python-option "X utf8"도 같이 준다 (둘째 겹)
    settings = (
        (sys.stdin, {"errors": "replace"}),  # 깨진 바이트가 와도 for line in sys.stdin 이 죽지 않게
        (sys.stdout, {"errors": "backslashreplace", "newline": "\n", "line_buffering": True}),
        (sys.stderr, {"errors": "backslashreplace"}),
    )
    for stream, options in settings:
        try:
            stream.reconfigure(encoding="utf-8", **options)
        except Exception:
            pass


def base_dir() -> Path:
    """실행 파일(PyInstaller) 또는 이 파일이 있는 폴더"""
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


def resolve_model() -> tuple[str, bool]:
    """(모델 경로 또는 이름, 로컬 폴더인가). 로컬 폴더면 네트워크를 쓰지 않는다."""
    candidates = []
    env = os.environ.get("MDV_WHISPER_MODEL")
    if env:
        candidates.append(Path(env))
    candidates.append(base_dir() / "models" / MODEL_DIR_NAME)
    for path in candidates:
        if (path / "model.bin").is_file():
            return str(path), True
    return MODEL_SIZE, False


def load_model():
    model_ref, local = resolve_model()
    frozen = getattr(sys, "frozen", False)
    if not local and frozen and os.environ.get("MDV_ALLOW_MODEL_DOWNLOAD") != "1":
        # 묶은 exe(설치판)는 같이 넣은 모델만 쓴다 — 없으면 480MB를 몰래 받지 않고 바로 알린다 (포장이 잘못된 것)
        print(
            f"[sidecar] 받아쓰기 모델이 없습니다 — {base_dir() / 'models' / MODEL_DIR_NAME} (또는 MDV_WHISPER_MODEL)",
            file=sys.stderr,
            flush=True,
        )
        sys.exit(3)
    if local:
        # 같이 넣은 모델만 쓴다 — 혹시라도 Hugging Face에 묻지 않게 막아 둔다 (키오스크는 오프라인일 수 있다)
        # ⚠️ huggingface_hub는 import할 때 이 값을 읽는다 — faster_whisper를 불러오기 전에 넣는다
        os.environ.setdefault("HF_HUB_OFFLINE", "1")

    # 묶은 exe에는 PyAV(av)를 넣지 않는다 (WAV는 read_wav가 직접 읽는다 — 아래). faster_whisper가 불러올 때
    # `import av`를 하므로, 없으면 빈 모듈을 대신 넣어 둔다. 파이썬으로 돌릴 때 av가 있으면 그대로 쓴다
    try:
        import av  # noqa: F401
    except ImportError:
        import types

        sys.modules["av"] = types.ModuleType("av")

    # 무거운 import는 여기서 — judge()만 쓰는 쪽(test_sidecar · 점검)이 모델 없이도 이 파일을 불러올 수 있게
    from faster_whisper import WhisperModel

    print(f"[sidecar] model={'local ' + model_ref if local else model_ref + ' (download)'}", file=sys.stderr, flush=True)
    return WhisperModel(model_ref, device="cpu", compute_type=COMPUTE_TYPE, local_files_only=local)


def read_wav(path: str):
    """
    16kHz · 모노 · 16bit PCM WAV를 직접 읽어 float32 배열로 돌려준다 (키오스크가 저장하는 형식 — src/main/storage.ts).

    PyAV(FFmpeg)를 쓰지 않으려는 것이다: 묶은 exe가 74MB 줄고, PyAV 휠에 든 GPL 코덱(libx264 · libx265)을 같이 배포하지
    않아도 되며, PyAV 버전에 따라 받아쓰기가 깨지는 일(av 19 — TypeError)도 없다.
    형식이 다르면 None — 그때는 경로를 그대로 넘겨 faster-whisper(PyAV)가 풀게 한다 (PyAV가 있을 때만 된다).
    """
    import wave

    import numpy as np

    with wave.open(path, "rb") as wav:
        if wav.getframerate() != 16000 or wav.getnchannels() != 1 or wav.getsampwidth() != 2 or wav.getcomptype() != "NONE":
            return None
        frames = wav.readframes(wav.getnframes())
    return np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768.0


def warm_up(model):
    """
    ready를 내기 전에 받아쓰기를 한 번 돌려 둔다 (2026-12-06).
    모델을 읽은 것만으로는 첫 받아쓰기가 느리다 — 무음 걸러내기(VAD) 모델을 처음 읽고, 첫 추론이 메모리를 잡는다.
    그 시간이 그날 첫 손님의 첫 문장에 걸리면 키오스크의 받아쓰기 제한 시간(8초)을 넘길 수 있다.
      ① VAD 켜고 무음 1초 — VAD 모델을 읽는다 (무음이라 받아쓰기는 하지 않는다)
      ② VAD 끄고 무음 1초 — 받아쓰기(디코더)를 한 번 돈다. 나온 글자는 버린다
    실패해도 사이드카는 그대로 뜬다 (첫 실제 받아쓰기가 조금 늦을 뿐이다).
    """
    import numpy as np

    t0 = time.time()
    silence = np.zeros(16000, dtype=np.float32)
    try:
        for vad in (True, False):
            segments, _info = model.transcribe(
                silence,
                language="ko",
                vad_filter=vad,
                vad_parameters={"min_silence_duration_ms": 500},
                word_timestamps=True,
            )
            list(segments)
        print(f"[sidecar] 미리 받아쓰기 한 번 ({int((time.time() - t0) * 1000)}ms)", file=sys.stderr, flush=True)
    except Exception as e:  # noqa: BLE001 — 데우기는 실패해도 넘어간다
        print(f"[sidecar] 미리 받아쓰기 실패 — {type(e).__name__}: {e}", file=sys.stderr, flush=True)


def main():
    import multiprocessing

    multiprocessing.freeze_support()  # 묶은 exe에서 어떤 패키지가 프로세스를 띄워도 사이드카가 통째로 다시 돌지 않게
    use_utf8_io()
    model = load_model()
    warm_up(model)
    print(json.dumps({"ready": True}), flush=True)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue

        parts = line.split("|", 4)
        req_id = parts[0] if parts else "0"
        try:
            handle(model, parts, req_id)
        except Exception as e:  # 한 요청이 실패해도 사이드카는 살아 있게 — 그 요청만 오류로 돌려준다
            print(f"[sidecar] 요청 실패 {req_id}: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
            print(json.dumps({"id": req_id, "error": f"{type(e).__name__}"}), flush=True)


def handle(model, parts, req_id):
    cmd = parts[1] if len(parts) > 1 else ""

    if cmd == "stt" and len(parts) == 4:
        _, _, audio_path, target_text = parts
        t0 = time.time()

        audio = read_wav(audio_path)
        if audio is None:
            if not hasattr(sys.modules.get("av"), "open"):
                raise ValueError("16kHz 모노 16bit WAV만 받아쓸 수 있습니다 (이 실행 파일에는 PyAV가 없습니다)")
            audio = audio_path  # 다른 형식 — PyAV로 (파이썬으로 돌릴 때)

        # ⑥ word_timestamps=True — 단어별 신뢰도 수집
        segments, _info = model.transcribe(
            audio,
            language="ko",
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 500},
            word_timestamps=True,
        )
        segments = list(segments)
        elapsed = int((time.time() - t0) * 1000)

        if not segments:
            print(json.dumps({"id": req_id, "cmd": "stt", "silent": True,
                              "elapsedMs": elapsed}), flush=True)
            return

        no_speech = float(sum(float(s.no_speech_prob) for s in segments) / len(segments))
        if no_speech > NO_SPEECH_THRESHOLD:
            print(json.dumps({"id": req_id, "cmd": "stt", "silent": True,
                              "elapsedMs": elapsed}), flush=True)
            return

        transcript = " ".join(s.text.strip() for s in segments)

        # 단어별 신뢰도 평균 (⑥)
        all_words = [w for s in segments for w in (s.words or [])]
        # w.probability는 numpy 값이다 — float() · bool()로 바꾸지 않으면 json.dumps가 실패한다 (numpy.bool_)
        avg_confidence = float(
            sum(float(w.probability) for w in all_words) / len(all_words)
            if all_words else 1.0
        )
        low_confidence = bool(avg_confidence < CONFIDENCE_LOW_THRESHOLD)

        print(json.dumps({
            "id": req_id, "cmd": "stt", "silent": False,
            "transcript": transcript, "elapsedMs": elapsed,
            "avgConfidence": round(avg_confidence, 3),
            "lowConfidence": low_confidence,
        }, ensure_ascii=False), flush=True)

    elif cmd == "analyze" and len(parts) == 5:
        _, _, job, age, transcript = parts
        result = judge(transcript, job, age)
        result["id"] = req_id
        result["cmd"] = "analyze"
        print(json.dumps(result, ensure_ascii=False), flush=True)

    elif cmd == "analyze_line" and len(parts) == 5 and "|" in parts[4]:
        # <id>|analyze_line|<job>|<age>|<문장 번호 0·1>|<그 문장의 받아쓰기>
        _, _, job, age, rest = parts
        line_no, transcript = rest.split("|", 1)
        result = judge(transcript, job, age, int(line_no))
        result["id"] = req_id
        result["cmd"] = "analyze_line"
        result["line"] = int(line_no)
        print(json.dumps(result, ensure_ascii=False), flush=True)

    else:
        print(json.dumps({"id": req_id, "error": "invalid input"}), flush=True)


if __name__ == "__main__":
    main()
