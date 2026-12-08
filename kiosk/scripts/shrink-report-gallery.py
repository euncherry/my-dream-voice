"""
scripts/shrink-report-gallery.py — 보호자 리포트 40가지 HTML 한 파일을 작게 줄인다 (2026-12-07)

  build-report-gallery.mjs가 만든 뒤 부른다:  python scripts/shrink-report-gallery.py <html 파일>

왜: Claude 앱의 HTML 보기는 약 500KB가 넘는 파일을 열지 못한다 (4.6MB였을 때 빈 화면).
  - 글꼴: 이 페이지에 실제로 나오는 글자만 남긴다 (Pretendard · 학교안심 둥근미소 — 한글 1만 1천여 자 → 수백 자)
  - 그림: 화면에 보이는 크기에 맞게 줄이고 WebP로 다시 담는다 (투명 마스크는 투명 그대로)
리포트의 문구 · 배치는 바뀌지 않는다. 그림은 PDF보다 조금 흐릴 수 있다 (점검용 페이지).

필요한 것: fonttools · brotli · Pillow  (pip install fonttools brotli pillow)
"""

import base64
import gzip
import io
import os
import re
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from PIL import Image

DATA = re.compile(r"data:([a-z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)")
# 그림의 긴 변 최대 픽셀 — 갤러리는 화면에 맞춰 줄여 보이므로 이 정도면 충분하다
MAX_SIDE = int(os.environ.get("MDV_GALLERY_MAX_SIDE", "190"))  # 2026-12-08 진짜 디자인으로 그림이 늘어 260 → 190 (500KB 안) · 크게 보려면 MDV_GALLERY_MAX_SIDE=2000 (500KB를 넘는다)
WEBP_QUALITY = 55
ALPHA_QUALITY = 40


def page_text(html: str) -> str:
    """base64를 뺀 나머지 — JS 안의 문구 · 문장까지 전부 들어 있다."""
    text = DATA.sub("", html)
    # JS 안의 \uXXXX 글자도 넣는다
    text += "".join(chr(int(h, 16)) for h in re.findall(r"\\u([0-9a-fA-F]{4})", text))
    # 숫자 · 영문 · 기본 기호는 늘 넣는다 (날짜 · 쪽 번호 등 실행 중에 만들어지는 글자)
    text += "".join(chr(c) for c in range(0x20, 0x7F))
    text += "·…—–‘’“”←→◀▶✓✕○×⚠ "
    return text


def shrink_font(raw: bytes, text: str) -> bytes:
    font = TTFont(io.BytesIO(raw))
    opts = subset.Options()
    opts.flavor = "woff2"
    # 기본 글자 모양 기능만 (kern · liga 등) — 전부 남기면 대체 글리프가 따라와 두 배가 된다
    opts.hinting = False
    opts.desubroutinize = True
    opts.notdef_outline = True
    sub = subset.Subsetter(opts)
    sub.populate(text=text)
    sub.subset(font)
    out = io.BytesIO()
    font.flavor = "woff2"
    font.save(out)
    return out.getvalue()


def shrink_image(raw: bytes) -> bytes:
    im = Image.open(io.BytesIO(raw))
    im.load()
    scale = min(1.0, MAX_SIDE / max(im.size))
    if scale < 1.0:
        im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    if im.mode not in ("RGB", "RGBA"):
        im = im.convert("RGBA" if "A" in im.getbands() else "RGB")
    out = io.BytesIO()
    # 투명도(가림판)는 기본이 무손실이라 그림보다 커진다 — 점검용이라 가장자리가 조금 거칠어도 된다
    im.save(out, "WEBP", quality=WEBP_QUALITY, alpha_quality=ALPHA_QUALITY, method=6)
    return out.getvalue()


MODULE = re.compile(r'<script type="module">\n(.*?)\n</script>', re.S)
# 압축한 코드를 풀어 모듈 스크립트로 붙인다 — CSP 'unsafe-inline'이 이렇게 붙인 인라인 스크립트도 허락한다 (eval · blob: 없이)
LOADER = """<script type="module">
const z = Uint8Array.from(atob("{b64}"), (c) => c.charCodeAt(0))
const code = await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream("gzip"))).text()
const s = document.createElement("script")
s.type = "module"
s.textContent = code
document.body.appendChild(s)
</script>"""


def pack_script(html: str) -> str:
    """앱 코드(React · 리포트 · 그림)를 gzip으로 눌러 담는다 — 글자로 된 코드는 3분의 1 가까이로 준다."""
    found = MODULE.findall(html)
    if len(found) != 1:
        raise SystemExit(f"모듈 스크립트가 {len(found)}개 — 1개여야 한다")
    packed = base64.b64encode(gzip.compress(found[0].encode("utf-8"), 9, mtime=0)).decode("ascii")
    return MODULE.sub(lambda _: LOADER.replace("{b64}", packed), html, count=1)


def main(path: str) -> None:
    html = open(path, encoding="utf-8").read()
    text = page_text(html)
    before = len(html.encode("utf-8"))

    def repl(m: re.Match) -> str:
        mime, b64 = m.group(1), m.group(2)
        raw = base64.b64decode(b64)
        if mime.startswith("font/"):
            new, new_mime = shrink_font(raw, text), "font/woff2"
        elif mime.startswith("image/") and mime != "image/svg+xml":
            new, new_mime = shrink_image(raw), "image/webp"
        else:
            return m.group(0)
        if len(new) >= len(raw):
            return m.group(0)
        return f"data:{new_mime};base64,{base64.b64encode(new).decode('ascii')}"

    html = DATA.sub(repl, html)
    html = pack_script(html)
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(html)
    after = len(html.encode("utf-8"))
    print(f"[report-gallery] 줄임 {before / 1024:.0f}KB → {after / 1024:.0f}KB")


if __name__ == "__main__":
    main(sys.argv[1])
