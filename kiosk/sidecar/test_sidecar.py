"""
sidecar.py 수동 테스트 — Enter로 녹음 시작/종료, 판정 결과 출력.

사용법:
    python test_sidecar.py
    python test_sidecar.py --job police --age 5

앱과 같은 길로 받아쓴다 (sidecar.load_model · read_wav) — sidecar/models 에 모델이 있으면 그것을 쓴다.
"""
import argparse
import threading
import tempfile
import sys
from pathlib import Path

import numpy as np
import sounddevice as sd
import soundfile as sf

sys.path.insert(0, str(Path(__file__).parent))
from sidecar import judge, load_model, read_wav

SR = 16000

JOBS = ["police", "singer", "astronaut", "creator"]
AGES = ["4", "5", "6+"]


def record_until_enter() -> np.ndarray:
    input("\nEnter를 누르면 녹음 시작...")
    print("● 녹음 중... 말하세요! (Enter로 종료)")

    chunks = []
    done = threading.Event()

    def callback(indata, frames, time_info, status):
        if not done.is_set():
            chunks.append(indata.copy())

    with sd.InputStream(samplerate=SR, channels=1, dtype="float32", callback=callback):
        input()
        done.set()

    print("■ 녹음 완료")
    return np.concatenate(chunks, axis=0).squeeze()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--job", default="police", choices=JOBS)
    parser.add_argument("--age", default="5", choices=AGES)
    args = parser.parse_args()

    print(f"직업: {args.job} / 연령: {args.age}")
    print("faster-whisper 로딩 중...")
    model = load_model()
    print("로딩 완료.")

    while True:
        audio = record_until_enter()

        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as f:
            sf.write(f.name, audio, SR, subtype="PCM_16")  # 키오스크와 같은 16bit PCM
            tmp_path = f.name

        segments, info = model.transcribe(
            read_wav(tmp_path),
            language="ko",
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 500},
        )
        segments = list(segments)

        if not segments:
            print("결과: 음성 없음 → retry")
            continue

        no_speech = sum(s.no_speech_prob for s in segments) / len(segments)
        text = " ".join(s.text.strip() for s in segments)
        print(f"\nWhisper 출력: {text!r}")
        print(f"no_speech_prob 평균: {no_speech:.3f}")

        result = judge(text, args.job, args.age)
        print("\n판정 결과:")
        for k, v in result.items():
            print(f"  {k}: {v}")

        again = input("\n다시 테스트? (y/n): ").strip().lower()
        if again != "y":
            break


if __name__ == "__main__":
    main()
