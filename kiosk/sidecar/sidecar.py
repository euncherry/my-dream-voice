"""
마이 드림 보이스 — STT 사이드카
Electron(main.js)이 spawn 후 stdin/stdout으로 통신.

프로토콜:
  stdout : {"ready": true}  — 모델 로드 완료 후 한 번
  stdin  : "<id>|stt|<wavPath>|<targetText>"
         : "<id>|analyze|<job>|<age>|<transcript>"
  stdout : {"id": <id>, "cmd": "stt",     "silent": bool, "transcript": str, "elapsedMs": int, "avgConfidence": float, "lowConfidence": bool}
         : {"id": <id>, "cmd": "analyze", "retry": bool, "cer": float, "phonemes": {...}, "text": str}

  직업: police / doctor / singer / roboticist / astronaut / creator
  연령: 4 / 5 / 6+
"""

import re
import sys
import json
import time
from faster_whisper import WhisperModel

MODEL_SIZE = "small"
COMPUTE_TYPE = "int8"
CER_RETRY_THRESHOLD = 0.55      # 이 초과면 엉뚱한 말 → retry
NO_SPEECH_THRESHOLD = 0.6       # no_speech_prob 이 이상이면 silent
CONFIDENCE_LOW_THRESHOLD = 0.5  # 단어 평균 신뢰도 이 미만이면 low_confidence

# ── 직업 × 연령별 판정 기준 ─────────────────────────────────────────
# sentences: CER 게이트용 목표 문장
# 모음사이ㄹ / 받침ㄹ / ㅣ앞ㅅㅆ / 다른모음앞ㅅㅆ: 체크할 음소 타입 (값은 미사용 — 자모 분해로 대체)
PHONEME_CHECK: dict = {
    "police": {
        "4": {
            "sentences": ["도둑 잡으러 출동", "우리가 도와줄게요"],
            "모음사이ㄹ": [],
            "받침ㄹ": [],
        },
        "5": {
            "sentences": ["저기 수상한 사람 발견", "꼼짝 마라 손 들어"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
            "받침ㄹ": [],
        },
        "6+": {
            "sentences": ["본부 수상한 사람을 발견했다", "꼼짝 마라 두 손 위로 올려"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
        },
    },
    "doctor": {
        "4": {
            "sentences": ["머리가 아파요", "그럼 약을 줄게요"],
            "모음사이ㄹ": [],
            "받침ㄹ": [],
        },
        "5": {
            "sentences": ["어디가 아파서 왔어요", "청진기로 소리 들어 볼게요"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
            "받침ㄹ": [],
        },
        "6+": {
            "sentences": ["환자분 진찰 시작할게요", "청진기로 숨소리 들어 볼게요"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
            "ㅣ앞ㅅㅆ": [],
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
            "ㅣ앞ㅅㅆ": [],
        },
        "6+": {
            "sentences": ["여러분 준비됐나요", "그럼 소리 크게 질러 주세요"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
        },
    },
    "roboticist": {
        "4": {
            "sentences": ["이제 앞으로 출발", "이리로 따라와"],
            "모음사이ㄹ": [],
            "받침ㄹ": [],
        },
        "5": {
            "sentences": ["첫 번째 명령 시작", "이제 스스로 앞으로 가"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
            "ㅣ앞ㅅㅆ": [],
        },
        "6+": {
            "sentences": ["시스템 준비 완료 테스트 시작", "오른손 들고 스스로 걸어 봐"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
            "ㅣ앞ㅅㅆ": [],
        },
    },
    "astronaut": {
        "4": {
            "sentences": ["우주로 날아가자", "별나라로 출발"],
            "모음사이ㄹ": [],
            "받침ㄹ": [],
        },
        "5": {
            "sentences": ["우주선 발사 준비 끝", "별을 찾으러 우주로 출발"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
            "받침ㄹ": [],
        },
        "6+": {
            "sentences": ["시스템 정상 우주 여행 시작", "신비로운 별을 찾으러 가자"],
            "모음사이ㄹ": [],
            "다른모음앞ㅅㅆ": [],
            "ㅣ앞ㅅㅆ": [],
        },
    },
    "creator": {
        "4": {
            "sentences": ["여러분 반가워요", "그럼 영상 시작할게요"],
            "모음사이ㄹ": [],
            "ㅣ앞ㅅㅆ": [],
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
    t = re.sub(r'\s+', '', target)
    r = re.sub(r'\s+', '', transcribed)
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
    """다른모음앞ㅅㅆ: ㅅ/ㅆ 다음이 ㅣ 아닌 모음인 경우의 수."""
    j = decompose_jamo(text)
    count = 0
    for i in range(len(j) - 1):
        if j[i] in ('ㅅ', 'ㅆ') and j[i + 1] in VOWELS and j[i + 1] != 'ㅣ':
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


COUNT_CHECKERS = {
    "모음사이ㄹ":    count_intervocalic_rieul,
    "받침ㄹ":        count_coda_rieul,
    "다른모음앞ㅅㅆ": count_siot_before_non_i,
    "ㅣ앞ㅅㅆ":      count_siot_before_i,
}


def _jamo_check(config: dict, text: str) -> dict:
    """config의 음소 타입 키에 대해 자모 분해로 개수 판정.
    expected = 타깃 문장 전체 기준, detected = transcript 기준."""
    sentences_text = " ".join(config["sentences"])
    return {
        ptype: {
            "detected": COUNT_CHECKERS[ptype](text),
            "expected": COUNT_CHECKERS[ptype](sentences_text),
        }
        for ptype in config
        if ptype != "sentences" and ptype in COUNT_CHECKERS
    }


# ── judge ────────────────────────────────────────────────────────────

def judge(text: str, job: str, age: str) -> dict:
    config = PHONEME_CHECK.get(job, {}).get(age)
    if not config:
        return {"retry": False, "cer": 0.0, "phonemes": {}, "text": text,
                "warn": f"unknown job/age: {job}/{age}"}

    # ① CER 게이트 — 목표 문장과 너무 다르면 retry
    target_sentence = " ".join(config["sentences"])
    c = cer(target_sentence, text)

    # ② 자모 분해 — retry 여부와 무관하게 항상 실행
    #    retry=True일 때도 phonemes를 반환해 analysis.ts가 활용할 수 있게 함 (개선 8)
    phonemes = _jamo_check(config, text)

    return {"retry": c > CER_RETRY_THRESHOLD, "cer": round(c, 3), "phonemes": phonemes, "text": text}


# ── main ─────────────────────────────────────────────────────────────

def main():
    model = WhisperModel(MODEL_SIZE, compute_type=COMPUTE_TYPE)
    print(json.dumps({"ready": True}), flush=True)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue

        parts = line.split("|", 4)
        req_id = parts[0] if parts else "0"
        cmd = parts[1] if len(parts) > 1 else ""

        if cmd == "stt" and len(parts) == 4:
            _, _, audio_path, target_text = parts
            t0 = time.time()

            # ⑥ word_timestamps=True — 단어별 신뢰도 수집
            segments, _info = model.transcribe(
                audio_path,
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
                continue

            no_speech = sum(s.no_speech_prob for s in segments) / len(segments)
            if no_speech > NO_SPEECH_THRESHOLD:
                print(json.dumps({"id": req_id, "cmd": "stt", "silent": True,
                                  "elapsedMs": elapsed}), flush=True)
                continue

            transcript = " ".join(s.text.strip() for s in segments)

            # 단어별 신뢰도 평균 (⑥)
            all_words = [w for s in segments for w in (s.words or [])]
            avg_confidence = (
                sum(w.probability for w in all_words) / len(all_words)
                if all_words else 1.0
            )
            low_confidence = avg_confidence < CONFIDENCE_LOW_THRESHOLD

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

        else:
            print(json.dumps({"id": req_id, "error": "invalid input"}), flush=True)


if __name__ == "__main__":
    main()
