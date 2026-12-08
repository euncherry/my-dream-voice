"""
보호자 리포트 그림을 PDF에 넣기 좋은 모양으로 바꾼다 (2026-12-08).

투명 그림(PNG · WebP)을 printToPDF에 그대로 넣으면 크로미움이 무손실로 풀어 넣어 PDF가 커진다.
그래서 색은 JPEG(<이름>.jpg), 투명도는 따로(<이름>-mask.webp · 검정 + 알파 · 무손실)로 나눠 두고
ReportPage.tsx의 Cutout이 CSS mask로 다시 합친다. 투명한 곳이 없는 그림은 JPEG 하나만 만든다.

CSS filter: drop-shadow는 PDF에서 그 그림 전체를 비트맵으로 굳힌다 (나눈 보람이 없다) —
그림자가 필요한 그림은 --shadow 로 그림자를 그림 안에 미리 그려 넣는다.

  python -I scripts/split-report-art.py <원본> <내보낼 경로(확장자 없이)> [--shadow dx,dy,blur,r,g,b,a] [--pxmm 8] [--max 1400] [--q 82] [--feather 24]

  --feather 반투명하게 그림 끝에 닿은 가장자리를 몇 px에 걸쳐 0으로 줄인다 (구름 · 상반신 — 안 하면 PDF에 그림 테두리 선이 비친다)
  --shadow  CSS drop-shadow와 같은 값 (dx · dy · blur는 mm, a는 0~1) — 그림이 종이에 찍히는 크기(--pxmm: 1mm에 몇 px)로 바꿔 그린다
"""

import argparse
import pathlib

from PIL import Image, ImageChops, ImageFilter, ImageStat


def bake_shadow(im: Image.Image, dx: float, dy: float, blur: float, rgba: tuple, pxmm: float) -> Image.Image:
    """그림 뒤에 그림자를 그린다 — 캔버스는 키우지 않는다 (CSS의 높이 · 위치 계산이 그대로 맞게)"""
    a = im.getchannel("A")
    # CSS drop-shadow의 blur 값은 표준편차의 2배
    sigma = blur * pxmm / 2
    shadow_a = Image.new("L", im.size, 0)
    shadow_a.paste(a, (round(dx * pxmm), round(dy * pxmm)))
    if sigma > 0:
        shadow_a = shadow_a.filter(ImageFilter.GaussianBlur(sigma))
    shadow_a = shadow_a.point(lambda v: round(v * rgba[3]))
    shadow = Image.new("RGBA", im.size, rgba[:3] + (0,))
    shadow.putalpha(shadow_a)
    return Image.alpha_composite(shadow, im)


def feather_edges(a: Image.Image, px: int) -> Image.Image:
    """반투명 안개가 그림 끝까지 닿아 있으면 PDF에서 그림 테두리가 가는 선으로 보인다 —
    그런 가장자리(가장 진한 곳이 200 미만)만 px만큼 0으로 서서히 줄인다. 진하게 잘린 가장자리(종이 끝에 붙이는 쪽)는 그대로"""
    w, h = a.size
    px = min(px, w // 2, h // 2)
    ramp = Image.linear_gradient("L")  # 위가 0, 아래가 255
    fade = Image.new("L", a.size, 255)
    edges = {
        "top": (a.crop((0, 0, w, 1)), ramp.resize((w, px)), (0, 0)),
        "bottom": (a.crop((0, h - 1, w, h)), ramp.rotate(180).resize((w, px)), (0, h - px)),
        "left": (a.crop((0, 0, 1, h)), ramp.rotate(90).resize((px, h)), (0, 0)),
        "right": (a.crop((w - 1, 0, w, h)), ramp.rotate(-90).resize((px, h)), (w - px, 0)),
    }
    for line, g, pos in edges.values():
        if line.getextrema()[1] < 200:
            band = fade.crop((pos[0], pos[1], pos[0] + g.width, pos[1] + g.height))
            fade.paste(ImageChops.multiply(band, g), pos)
    return ImageChops.multiply(a, fade)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("out")
    ap.add_argument("--shadow")
    ap.add_argument("--pxmm", type=float, default=8)
    ap.add_argument("--max", type=int, default=1400)
    ap.add_argument("--q", type=int, default=82)
    ap.add_argument("--feather", type=int, default=0)
    args = ap.parse_args()

    im = Image.open(args.src)
    im = im.convert("RGBA")
    if max(im.size) > args.max:
        s = args.max / max(im.size)
        im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    if args.shadow:
        dx, dy, blur, r, g, b, alpha = (float(v) for v in args.shadow.split(","))
        im = bake_shadow(im, dx, dy, blur, (int(r), int(g), int(b), alpha), args.pxmm)

    out = pathlib.Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    a = im.getchannel("A")
    if args.feather:
        a = feather_edges(a, args.feather)
    rgb = im.convert("RGB")
    opaque = a.getextrema()[0] == 255
    if not opaque:
        # 투명한 곳은 보이는 곳의 평균색으로 칠한다 — JPEG이 가장자리에서 번지지 않게 (반투명 가장자리는 제 색 그대로)
        visible = a.point(lambda v: 255 if v > 0 else 0)
        mean = tuple(round(v) for v in ImageStat.Stat(rgb, visible).mean)
        rgb = Image.composite(rgb, Image.new("RGB", im.size, mean), visible)
    rgb.save(out.with_suffix(".jpg"), "JPEG", quality=args.q, optimize=True)
    msg = f"{out.name}.jpg {im.width}x{im.height} {out.with_suffix('.jpg').stat().st_size // 1024}KB"
    if not opaque:
        mask = out.with_name(out.name + "-mask.webp")
        # CSS mask는 그림의 알파를 본다 — WebP에는 회색 한 채널 형식이 없어 검정 + 알파로 담는다
        plate = Image.new("RGBA", im.size, (0, 0, 0, 0))
        plate.putalpha(a)
        plate.save(mask, "WEBP", lossless=True, method=6)
        msg += f" + mask {mask.stat().st_size // 1024}KB"
    print(msg)


if __name__ == "__main__":
    main()
