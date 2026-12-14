#!/usr/bin/env python3
"""샘플 사진 4장을 직접 그려서 만든다 (저작권 걱정 없는 자체 생성 이미지).

    python3 tools/make_samples.py

결과물은 photos/ 폴더에 저장된다. 실제 사진을 넣기 시작하면 지워도 된다.
"""
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "photos")
FONT_PATH = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"


def vertical_gradient(w, h, stops):
    """stops: [(위치 0~1, (r,g,b)), ...] 를 위에서 아래로 보간."""
    ys = np.linspace(0.0, 1.0, h)
    positions = [s[0] for s in stops]
    out = np.zeros((h, 3), dtype=np.float64)
    for channel in range(3):
        out[:, channel] = np.interp(ys, positions, [s[1][channel] for s in stops])
    return np.repeat(out[:, None, :], w, axis=1)


def radial_glow(w, h, cx, cy, radius, color, strength=1.0):
    xs = np.arange(w)[None, :]
    ys = np.arange(h)[:, None]
    dist = np.sqrt((xs - cx) ** 2 + (ys - cy) ** 2) / max(radius, 1)
    falloff = np.clip(1.0 - dist, 0.0, 1.0) ** 2
    layer = np.zeros((h, w, 3), dtype=np.float64)
    for channel in range(3):
        layer[:, :, channel] = falloff * color[channel] * strength
    return layer


def grain(arr, amount=4.0, seed=0):
    rng = np.random.default_rng(seed)
    noise = rng.normal(0.0, amount, arr.shape)
    return np.clip(arr + noise, 0, 255)


def vignette(arr, strength=0.35):
    h, w = arr.shape[:2]
    xs = np.linspace(-1, 1, w)[None, :]
    ys = np.linspace(-1, 1, h)[:, None]
    dist = np.sqrt(xs ** 2 + ys ** 2) / np.sqrt(2)
    mask = 1.0 - strength * (dist ** 2)
    return np.clip(arr * mask[:, :, None], 0, 255)


def to_image(arr):
    return Image.fromarray(arr.astype(np.uint8), mode="RGB")


def draw_caption(img, text):
    draw = ImageDraw.Draw(img, "RGBA")
    size = max(18, int(img.width * 0.016))
    try:
        font = ImageFont.truetype(FONT_PATH, size)
    except Exception:
        return img
    padding = int(size * 1.1)
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    x = img.width - tw - padding
    y = img.height - th - padding
    draw.rounded_rectangle(
        [x - padding * 0.7, y - padding * 0.5, x + tw + padding * 0.7, y + th + padding * 0.6],
        radius=int(size * 0.7),
        fill=(0, 0, 0, 70),
    )
    draw.text((x, y), text, font=font, fill=(255, 255, 255, 165))
    return img


def make_sunrise(w=1920, h=1080):
    arr = vertical_gradient(w, h, [
        (0.00, (26, 20, 56)),
        (0.38, (120, 62, 96)),
        (0.62, (222, 122, 92)),
        (0.80, (247, 180, 122)),
        (1.00, (255, 226, 180)),
    ])
    arr += radial_glow(w, h, w * 0.62, h * 0.68, w * 0.42, (255, 214, 150), 0.75)
    arr = np.clip(arr, 0, 255)
    img = to_image(arr)

    # 해
    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    sun_r = int(h * 0.075)
    gd.ellipse([w * 0.62 - sun_r * 1.9, h * 0.68 - sun_r * 1.9,
                w * 0.62 + sun_r * 1.9, h * 0.68 + sun_r * 1.9],
               fill=(255, 232, 190, 90))
    glow = glow.filter(ImageFilter.GaussianBlur(int(h * 0.04)))
    img = Image.alpha_composite(img.convert("RGBA"), glow).convert("RGB")

    d = ImageDraw.Draw(img, "RGBA")
    d.ellipse([w * 0.62 - sun_r, h * 0.68 - sun_r, w * 0.62 + sun_r, h * 0.68 + sun_r],
              fill=(255, 243, 214, 235))

    # 능선
    xs = np.linspace(0, 1, w)
    ridge = 0.74 + 0.05 * np.sin(xs * 5.1) + 0.03 * np.sin(xs * 11.3 + 1.2) + 0.015 * np.sin(xs * 27)
    d.polygon([(0, h)] + [(int(x * w), int(y * h)) for x, y in zip(xs, ridge)] + [(w, h)],
              fill=(38, 30, 52, 235))
    ridge2 = 0.83 + 0.035 * np.sin(xs * 3.4 + 2.0) + 0.02 * np.sin(xs * 9.0)
    d.polygon([(0, h)] + [(int(x * w), int(y * h)) for x, y in zip(xs, ridge2)] + [(w, h)],
              fill=(20, 16, 30, 250))

    arr = grain(np.asarray(img).astype(np.float64), 2.2, seed=1)
    img = to_image(vignette(arr, 0.3))
    return draw_caption(img, "샘플 사진 1")


def make_waves(w=1920, h=1080):
    arr = vertical_gradient(w, h, [
        (0.00, (8, 24, 48)),
        (0.45, (14, 72, 96)),
        (0.78, (30, 140, 150)),
        (1.00, (128, 214, 196)),
    ])
    arr += radial_glow(w, h, w * 0.30, h * 0.25, w * 0.5, (110, 200, 255), 0.35)
    arr = np.clip(arr, 0, 255)
    img = to_image(arr)

    d = ImageDraw.Draw(img, "RGBA")
    xs = np.linspace(0, 1, w)
    for i in range(7):
        base = 0.55 + i * 0.055
        amp = 0.022 + i * 0.004
        ys = base + amp * np.sin(xs * (3.0 + i * 0.7) + i * 1.1) + 0.01 * np.sin(xs * (11 + i * 2))
        alpha = 40 + i * 22
        shade = (10 + i * 6, 40 + i * 12, 60 + i * 10, alpha)
        d.polygon([(0, h)] + [(int(x * w), int(y * h)) for x, y in zip(xs, ys)] + [(w, h)],
                  fill=shade)

    arr = grain(np.asarray(img).astype(np.float64), 2.0, seed=2)
    img = to_image(vignette(arr, 0.32))
    return draw_caption(img, "샘플 사진 2")


def make_bokeh(w=1080, h=1620):
    arr = vertical_gradient(w, h, [
        (0.00, (16, 12, 40)),
        (0.45, (58, 32, 88)),
        (0.75, (140, 66, 116)),
        (1.00, (232, 150, 150)),
    ])
    arr += radial_glow(w, h, w * 0.72, h * 0.80, w * 0.8, (255, 190, 160), 0.30)
    arr = np.clip(arr, 0, 255)
    img = to_image(arr)

    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    rng = np.random.default_rng(7)
    for _ in range(26):
        cx = rng.uniform(0, w)
        cy = rng.uniform(h * 0.15, h)
        r = rng.uniform(w * 0.02, w * 0.10)
        a = int(rng.uniform(28, 80))
        tint = rng.choice([[255, 224, 190], [210, 200, 255], [255, 190, 210]])
        gd.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(int(tint[0]), int(tint[1]), int(tint[2]), a))
    glow = glow.filter(ImageFilter.GaussianBlur(w * 0.012))
    img = Image.alpha_composite(img.convert("RGBA"), glow).convert("RGB")

    arr = grain(np.asarray(img).astype(np.float64), 2.6, seed=3)
    img = to_image(vignette(arr, 0.34))
    return draw_caption(img, "샘플 사진 3 · 세로")


def make_shapes(w=1600, h=1200):
    arr = vertical_gradient(w, h, [
        (0.00, (250, 240, 224)),
        (0.55, (246, 214, 190)),
        (1.00, (232, 168, 150)),
    ])
    arr = np.clip(arr, 0, 255)
    img = to_image(arr)

    d = ImageDraw.Draw(img, "RGBA")
    d.ellipse([w * 0.08, h * 0.18, w * 0.52, h * 0.88], fill=(64, 92, 148, 205))
    d.ellipse([w * 0.46, h * 0.30, w * 0.78, h * 0.72], fill=(238, 128, 96, 180))
    d.rounded_rectangle([w * 0.60, h * 0.10, w * 0.92, h * 0.44],
                        radius=int(w * 0.05), fill=(52, 140, 128, 190))
    d.polygon([(w * 0.30, h * 0.92), (w * 0.46, h * 0.58), (w * 0.62, h * 0.92)],
              fill=(255, 214, 132, 220))
    d.line([(0, h * 0.72), (w, h * 0.58)], fill=(255, 255, 255, 120), width=int(h * 0.006))

    arr = grain(np.asarray(img).astype(np.float64), 1.8, seed=4)
    img = to_image(vignette(arr, 0.22))
    return draw_caption(img, "샘플 사진 4")


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    jobs = [
        ("sample-01-sunrise.jpg", make_sunrise),
        ("sample-02-waves.jpg", make_waves),
        ("sample-03-dusk-portrait.jpg", make_bokeh),
        ("sample-04-shapes.jpg", make_shapes),
    ]
    for name, fn in jobs:
        img = fn()
        path = os.path.join(OUT_DIR, name)
        # 사진이라 JPEG 로 저장 (용량을 줄여 태블릿에서도 빠르게 뜨도록)
        img.save(path, "JPEG", quality=86, optimize=True, progressive=True)
        print("%s  %dx%d  %.0fKB" % (name, img.width, img.height, os.path.getsize(path) / 1024))


if __name__ == "__main__":
    main()
