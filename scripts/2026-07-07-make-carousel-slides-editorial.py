#!/usr/bin/env python3
"""
Editorial-ink carousel: cream paper, serif type, rust accent, hand-drawn
annotation marks, faint magazine folio numerals. Full 7-slide deck.
"""
import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 1350
MARGIN = 96
RIGHT = W - MARGIN

BG      = (240, 232, 217)
INK     = (32, 27, 23)
RUST    = (176, 68, 44)
MUTED   = (100, 90, 80)
BRIGHT  = (55, 48, 42)
RULE    = (203, 190, 170)
FOLIO   = (223, 212, 191)   # faint watermark numeral

DVS  = "/usr/share/fonts/truetype/dejavu/"
LIB  = "/usr/share/fonts/truetype/liberation/"

def font(path, size):
    return ImageFont.truetype(path, size)

F_KICKER  = font(LIB + "LiberationSans-Bold.ttf", 23)
F_H1      = font(DVS + "DejaVuSerif-Bold.ttf", 60)
F_STAT    = font(DVS + "DejaVuSerif-Bold.ttf", 116)
F_STAT_2  = font(DVS + "DejaVuSerif-Bold.ttf", 92)
F_BODY    = font(DVS + "DejaVuSerif.ttf", 30)
F_BODY_IT = font(DVS + "DejaVuSerif-Italic.ttf", 32)
F_FOOT    = font(LIB + "LiberationSans-Regular.ttf", 21)
F_FOOT_B  = font(LIB + "LiberationSans-Bold.ttf", 21)
F_QUOTE   = font(DVS + "DejaVuSerif-Bold.ttf", 200)
F_FOLIO   = font(DVS + "DejaVuSerif-Bold.ttf", 340)
F_COLLBL  = font(DVS + "DejaVuSerif.ttf", 23)
F_COLLBL2 = font(LIB + "LiberationSans-Bold.ttf", 25)

def grain(im, amount=6, seed=7):
    arr = np.array(im).astype(np.int16)
    rng = np.random.default_rng(seed)
    noise = rng.integers(-amount, amount, arr.shape[:2])[..., None]
    arr = np.clip(arr + noise, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, mode="RGB")

def wrap(draw, text, f, max_w):
    words, lines, cur = text.split(" "), [], ""
    for w in words:
        trial = (cur + " " + w).strip()
        if draw.textlength(trial, font=f) <= max_w:
            cur = trial
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines

def sketchy_ellipse(draw, box, color, passes=3, jitter=4, seed=0):
    """Rough hand-drawn-looking annotation circle around a bbox."""
    rng = np.random.default_rng(seed)
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    rx, ry = (x1 - x0) / 2, (y1 - y0) / 2
    for p in range(passes):
        pts = []
        n = 60
        for i in range(n + 1):
            a = 2 * np.pi * i / n
            jx = rng.uniform(-jitter, jitter)
            jy = rng.uniform(-jitter, jitter)
            pts.append((cx + rx * np.cos(a) + jx, cy + ry * np.sin(a) + jy))
        draw.line(pts, fill=color, width=2)

def folio_numeral(im, page):
    d = ImageDraw.Draw(im, "RGBA")
    txt = f"{page:02d}"
    d.text((RIGHT - 210, 40), txt, font=F_FOLIO, fill=(*FOLIO, 255))

def footer(d, page, total):
    d.line([(MARGIN, 1213), (RIGHT, 1213)], fill=RULE, width=2)
    d.text((MARGIN, 1263), "CHRISTINE PENG", font=F_FOOT_B, fill=INK)
    d.text((MARGIN, 1290), f"China's Clean Tech Exports  ·  {page}/{total}", font=F_FOOT, fill=MUTED)

def render(spec, page, total=7):
    im = Image.new("RGB", (W, H), BG)
    im = grain(im, 6, seed=page)
    folio_numeral(im, page)
    d = ImageDraw.Draw(im)

    if spec.get("dropquote"):
        d.text((MARGIN - 22, 46), "“", font=F_QUOTE, fill=(210, 195, 175))

    ky = 300 if spec.get("dropquote") else 132
    d.text((MARGIN, ky), spec["kicker"].upper(), font=F_KICKER, fill=RUST)
    d.line([(MARGIN, ky + 40), (MARGIN + 300, ky + 40)], fill=RUST, width=2)

    y = ky + 78
    for line, is_rust in spec["headline"]:
        d.text((MARGIN, y), line, font=F_H1, fill=RUST if is_rust else INK)
        y += 78

    y += 20

    if spec.get("stat"):
        s = spec["stat"]
        bbox = d.textbbox((MARGIN, y), s, font=F_STAT)
        sketchy_ellipse(d, (bbox[0] - 22, bbox[1] - 14, bbox[2] + 22, bbox[3] + 18), RUST, seed=page)
        d.text((MARGIN, y), s, font=F_STAT, fill=INK)
        y += 148

    if spec.get("stat_columns"):
        cols = spec["stat_columns"]
        col_w = (RIGHT - MARGIN) / len(cols)
        for i, c in enumerate(cols):
            cx = MARGIN + i * col_w
            d.text((cx, y), c["value"], font=F_STAT_2, fill=RUST)
        y += 120
        for i, c in enumerate(cols):
            cx = MARGIN + i * col_w
            d.text((cx, y), c["label"], font=F_COLLBL2, fill=INK)
            if i > 0:
                d.line([(cx - 40, y - 10), (cx - 40, y + 130)], fill=RULE, width=2)
        y += 70

    if spec.get("pullquote"):
        y += 6
        for line in wrap(d, spec["pullquote"], F_BODY_IT, RIGHT - MARGIN - 20):
            d.text((MARGIN + 20, y), line, font=F_BODY_IT, fill=INK)
            y += 44
        y += 8

    max_w = RIGHT - MARGIN
    if spec.get("body_bright"):
        for line in wrap(d, spec["body_bright"], F_BODY, max_w):
            d.text((MARGIN, y), line, font=F_BODY, fill=BRIGHT)
            y += 46
        y += 22

    if spec.get("body_muted"):
        for line in wrap(d, spec["body_muted"], F_BODY, max_w):
            d.text((MARGIN, y), line, font=F_BODY, fill=MUTED)
            y += 46
        y += 10

    if spec.get("cta_pill"):
        y += 24
        pill_font = font(LIB + "LiberationSans-Bold.ttf", 27)
        text = spec["cta_pill"]
        pad_x, pad_y = 38, 24
        tw = d.textlength(text, font=pill_font)
        x1, y1 = MARGIN + tw + pad_x * 2, y + pill_font.size + pad_y * 2
        d.rounded_rectangle([MARGIN, y, x1, y1], radius=(y1 - y) / 2, outline=RUST, width=3)
        d.text((MARGIN + pad_x, y + pad_y - 2), text, font=pill_font, fill=RUST)
        y = y1 + 40
        if spec.get("small_note"):
            for line in wrap(d, spec["small_note"], F_FOOT, max_w):
                d.text((MARGIN, y), line, font=F_FOOT, fill=MUTED)
                y += 32

    footer(d, page, total)
    return im

SLIDES = [
    dict(
        kicker="China's Clean Tech Exports",
        headline=[("Europe just", False), ("beat fossil fuel.", True)],
        body_muted="Wind and solar out-generated coal, gas and oil across the EU in 2025 "
                    "— the first year that's ever happened. The report comes from Ember, "
                    "the same outfit whose export data built my map.",
        dropquote=True,
    ),
    dict(
        kicker="The crossover",
        headline=[("Thirty percent,", False), ("for the first time.", True)],
        stat="30%",
        body_bright="of EU electricity came from wind and solar in 2025 — versus 29% "
                    "from fossil fuels. Five years ago it was 20%.",
        body_muted="Solar did most of the work: a record 369 TWh, its fourth straight "
                   "year of 20%-plus growth.",
    ),
    dict(
        kicker="A week later",
        headline=[("Then the grid", False), ("got tested.", True)],
        body_muted="Europe is mid-heatwave as I write this. Solar is setting records "
                   "by day. The grid is not having as easy a night.",
    ),
    dict(
        kicker="This week's numbers",
        headline=[("Same week,", False), ("opposite records.", True)],
        stat="€1,038/MWh",
        body_bright="Belgium's electricity price hit an all-time high — the same week "
                    "German solar covered 33–39% of the grid at midday.",
        body_muted="France throttled nuclear output; its rivers had gotten too warm "
                   "to cool the reactors.",
    ),
    dict(
        kicker="Ember's diagnosis",
        headline=[("Their fix,", False), ("in their words:", True)],
        pullquote="“the surging battery pipeline can limit the EU's costly gas use.”",
        body_muted="Store what solar makes at noon. Spend it at seven pm. "
                   "That's the whole idea.",
    ),
    dict(
        kicker="Which is where my map comes in",
        headline=[("Batteries don't", False), ("go where panels go.", True)],
        stat_columns=[
            dict(value="43%", label="Europe's share, batteries"),
            dict(value="41%", label="Europe's share, EVs"),
        ],
        body_muted="Africa gets the solar headline. Europe gets the hardware that "
                   "stores it — and it's arriving fast: Chinese battery makers signed "
                   "25+ GWh of new European grid contracts in June alone.",
    ),
    dict(
        kicker="Two reports, one grid",
        headline=[("Go see", False), ("for yourself.", True)],
        body_muted="Flip the map to Batteries or EVs. Europe lights up — for exactly "
                   "the reason Ember just spent forty pages explaining.",
        cta_pill="chris-tine-wei.github.io/china-clean-tech-exports",
        small_note="Built with Mapbox GL + Scrollama + Python/pandas · Data: Ember (CC-BY-4.0)",
    ),
]

if __name__ == "__main__":
    imgs = []
    for i, spec in enumerate(SLIDES, start=1):
        im = render(spec, i, len(SLIDES))
        im.save(f"editorial-slide-{i}.png")
        imgs.append(im.convert("RGB"))
        print("wrote", f"editorial-slide-{i}.png")
    from PIL import Image as _I
    _I.init()
    imgs[0].save("2026-07-07-eu-battery-carousel-editorial.pdf", save_all=True, append_images=imgs[1:])
    print("wrote pdf")
