"""
받아쓰기 모델(faster-whisper small)을 sidecar/models/faster-whisper-small/ 에 받아 둔다 — 빌드할 때 한 번.

설치판에 같이 넣어 키오스크 PC가 인터넷 없이도 돌게 하려는 것이다 (sidecar.py resolve_model).
받는 곳: Hugging Face `Systran/faster-whisper-small` (faster-whisper가 "small"로 받는 것과 같은 모델 · MIT)
버전(revision)과 model.bin의 SHA-256을 고정해 둔다 — 받다 만 파일이나 바뀐 파일이 설치판에 들어가지 않게.

    python fetch_model.py            # 이미 있고 맞으면 건너뛴다
    python fetch_model.py --force    # 다시 받는다
"""

import hashlib
import shutil
import sys
from pathlib import Path

REPO = "Systran/faster-whisper-small"
REVISION = "536b0662742c02347bc0e980a01041f333bce120"
MODEL_SHA256 = "3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671"
MODEL_BYTES = 483_546_902
TARGET = Path(__file__).resolve().parent / "models" / "faster-whisper-small"
# WhisperModel이 읽는 파일만 (README 등은 받지 않는다)
FILES = ["model.bin", "config.json", "tokenizer.json", "vocabulary.txt", "vocabulary.json", "preprocessor_config.json"]
REQUIRED = ["model.bin", "config.json", "tokenizer.json"]


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(8 * 1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def problem() -> str | None:
    """지금 폴더가 쓸 수 있는 상태가 아니면 그 까닭"""
    missing = [n for n in REQUIRED if not (TARGET / n).is_file()]
    if missing:
        return f"빠진 파일: {', '.join(missing)}"
    if not any((TARGET / n).is_file() for n in ("vocabulary.txt", "vocabulary.json")):
        return "빠진 파일: vocabulary"
    model = TARGET / "model.bin"
    if model.stat().st_size != MODEL_BYTES:
        return f"model.bin 크기가 다름 ({model.stat().st_size} != {MODEL_BYTES})"
    if sha256_of(model) != MODEL_SHA256:
        return "model.bin SHA-256이 다름"
    return None


def main() -> int:
    force = "--force" in sys.argv
    if not force and (TARGET / "model.bin").is_file():
        why = problem()
        if why is None:
            print(f"[fetch_model] 이미 있음 (확인됨) — {TARGET}")
            return 0
        print(f"[fetch_model] 있는 파일이 맞지 않아 다시 받는다 — {why}")

    from huggingface_hub import snapshot_download

    TARGET.mkdir(parents=True, exist_ok=True)
    snapshot_download(repo_id=REPO, revision=REVISION, local_dir=str(TARGET), allow_patterns=FILES)
    # huggingface_hub가 받는 폴더 안에 남기는 .cache — 모델이 아니다
    shutil.rmtree(TARGET / ".cache", ignore_errors=True)

    why = problem()
    if why is not None:
        print(f"[fetch_model] 받은 파일이 맞지 않다 — {why}", file=sys.stderr)
        return 1
    size_mb = sum(p.stat().st_size for p in TARGET.rglob("*") if p.is_file()) / 1024 / 1024
    print(f"[fetch_model] 받음 (확인됨) — {TARGET} ({size_mb:.0f} MB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
