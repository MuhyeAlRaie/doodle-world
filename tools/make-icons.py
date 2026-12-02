#!/usr/bin/env python3
"""
Doodle World — brand asset generator (PWA icons + favicon).
Draws a doodle-style app icon: violet rounded square, paper sheet,
crayon sun and a squiggle — matching the marketing identity.
Run:  python3 tools/make-icons.py
"""
from PIL import Image, ImageDraw

INK = (43, 33, 88, 255)        # #2B2158
PRIMARY = (91, 95, 233, 255)   # #5B5FE9
ACCENT = (255, 107, 107, 255)  # #FF6B6B
SUNNY = (255, 201, 60, 255)    # #FFC93C
TEAL = (46, 196, 182, 255)     # #2EC4B6
PAPER = (255, 253, 247, 255)   # #FFFDF7


def rounded(draw, box, radius, fill):
    draw.rounded_rectangle(box, radius=radius, fill=fill)


def draw_icon(size: int, maskable: bool = False) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    s = size / 512.0

    if maskable:
        # Full-bleed background with safe-zone padding for the art.
        d.rectangle([0, 0, size, size], fill=PRIMARY)
        ox, oy = 96 * s, 96 * s
        art = size - 192 * s
    else:
        rounded(d, [8 * s, 8 * s, size - 8 * s, size - 8 * s], radius=110 * s, fill=PRIMARY)
        ox, oy = 62 * s, 62 * s
        art = size - 124 * s

    # Paper sheet (slightly rotated white rect)
    paper = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    pd = ImageDraw.Draw(paper)
    pw = art * 0.62
    ph = art * 0.80
    px = ox + (art - pw) / 2
    py = oy + (art - ph) / 2
    pd.rounded_rectangle([px, py, px + pw, py + ph], radius=18 * s, fill=PAPER)
    paper = paper.rotate(-8, center=(px + pw / 2, py + ph / 2), resample=Image.BICUBIC)
    img.alpha_composite(paper)

    # Crayon sun on the paper
    cx, cy = px + pw * 0.38, py + ph * 0.34
    r = pw * 0.21
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=SUNNY)
    for ang in range(0, 360, 45):
        import math
        x1 = cx + math.cos(math.radians(ang)) * r * 1.25
        y1 = cy + math.sin(math.radians(ang)) * r * 1.25
        x2 = cx + math.cos(math.radians(ang)) * r * 1.6
        y2 = cy + math.sin(math.radians(ang)) * r * 1.6
        d.line([x1, y1, x2, y2], fill=SUNNY, width=max(3, int(10 * s)))

    # A squiggle drawing line
    y = py + ph * 0.62
    x0 = px + pw * 0.16
    x1 = px + pw * 0.84
    amp = ph * 0.07
    steps = 40
    prev = (x0, y)
    for i in range(1, steps + 1):
        t = i / steps
        x = x0 + (x1 - x0) * t
        yy = y + math.sin(t * math.pi * 3) * amp
        d.line([prev, (x, yy)], fill=ACCENT, width=max(3, int(14 * s)))
        prev = (x, yy)

    # A star (top-right of paper)
    import math
    scx, scy = px + pw * 0.74, py + ph * 0.20
    sr = pw * 0.12
    pts = []
    for i in range(10):
        ang = math.pi * i / 5 - math.pi / 2
        rr = sr if i % 2 == 0 else sr * 0.45
        pts.append((scx + math.cos(ang) * rr, scy + math.sin(ang) * rr))
    d.polygon(pts, fill=TEAL)

    return img


def main():
    import os
    out = os.path.join(os.path.dirname(__file__), "..", "app", "assets", "icons")
    os.makedirs(out, exist_ok=True)
    draw_icon(512).save(os.path.join(out, "icon-512.png"))
    draw_icon(192).save(os.path.join(out, "icon-192.png"))
    draw_icon(512, maskable=True).save(os.path.join(out, "icon-maskable-512.png"))
    draw_icon(192, maskable=True).save(os.path.join(out, "icon-maskable-192.png"))
    draw_icon(64).save(os.path.join(out, "favicon.png"))
    print("icons written to", os.path.abspath(out))


if __name__ == "__main__":
    main()
