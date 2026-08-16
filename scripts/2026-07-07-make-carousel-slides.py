#!/usr/bin/env python3
"""
Generate the 2026-07-07 LinkedIn carousel: "Europe just beat fossil fuel"
Matches the visual template of linkedin/2026-07-03-carousel exactly
(colors, fonts, layout, arc motif) so it reads as the same series.
"""
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 1350
MARGIN = 96
RIGHT = W - MARGIN

# --- palette (sampled from the existing carousel) ---
BG_BASE   = (9, 17, 37)
BG_DEEP   = (5, 10, 21)
GLOW      = (25, 90, 105)      # additive glow center, top-right
TEAL      = (47, 230, 214)
ORANGE    = (244, 169, 59)
WHITE     = (232, 238, 247)
BRIGHT    = (214, 224, 236)    # slightly softer than pure white, for explainer lines
GRAY      = (123, 142, 169)    # muted body
RULE      = (33, 46, 64)
PILL_TEXT = (7, 20, 33)

FONT_DIR = "/usr/share/fonts/truetype/liberation/"
def font(size, bold=True):
    return ImageFont.truetype(FONT_DIR + ("LiberationSans-Bold.ttf" if bold else "LiberationSans-Regular.ttf"), size)

F_EYEBROW = font(24, True)
F_H1      = font(58, True)
F_STAT_1  = font(112, True)   # single big stat
F_STAT_2  = font(88, True)    # 2-3 column stat (smaller so it fits)
F_BODY    = font(29, False)
F_FOOT    = font(23, False)
F_PAGE    = font(23, True)
F_PILL    = font(28, True)
F_COLLBL  = font(22, False)

def make_background():
    """Dark navy base with a soft teal glow blob top-right, numpy for smooth blend."""
    yy, xx = np.mgrid[0:H, 0:W]
    cx, cy, r = W * 0.86, H * 0.14, 620.0
    d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / r
    t = np.clip(1.0 - d, 0, 1) ** 1.6  # falloff

    # vertical deepen towards bottom
    vert = np.clip(yy / H, 0, 1)
    base = np.stack([np.full((H, W), c, dtype=np.float32) for c in BG_BASE], axis=-1)
    deep = np.stack([np.full((H, W), c, dtype=np.float32) for c in BG_DEEP], axis=-1)
    bg = base * (1 - vert[..., None]) + deep * vert[..., None]

    glow = np.stack([np.full((H, W), c, dtype=np.float32) for c in GLOW], axis=-1)
    out = bg + glow * t[..., None] * 0.9
    out = np.clip(out, 0, 255).astype(np.uint8)
    return Image.fromarray(out, mode="RGB")

def wrap(draw, text, f, max_w):
    words = text.split(" ")
    lines, cur = [], ""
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

def draw_arcs(draw, seed=1):
    """Fan of thin arc lines with dots, converging bottom-left -- matches slide 1/7 motif."""
    origin = (130, H - 150)
    targets = [(712, 271), (842, 405), (927, 594), (596, 446)]
    for i, (tx, ty) in enumerate(targets):
        # quadratic bezier with a mild bow
        mx, my = (origin[0] + tx) / 2, (origin[1] + ty) / 2
        bow = 60 * (1 if i % 2 == 0 else -1)
        cx, cy = mx + bow, my
        pts = []
        for s in range(0, 41):
            u = s / 40
            x = (1 - u) ** 2 * origin[0] + 2 * (1 - u) * u * cx + u ** 2 * tx
            y = (1 - u) ** 2 * origin[1] + 2 * (1 - u) * u * cy + u ** 2 * ty
            pts.append((x, y))
        draw.line(pts, fill=(40, 110, 115), width=2)
        r = 5
        draw.ellipse([tx - r, ty - r, tx + r, ty + r], fill=TEAL)
    r = 6
    draw.ellipse([origin[0] - r, origin[1] - r, origin[0] + r, origin[1] + r], fill=TEAL)

def rounded_pill(draw, xy, text, f, fill):
    x0, y0 = xy
    pad_x, pad_y = 40, 26
    tw = draw.textlength(text, font=f)
    th = f.size
    x1 = x0 + tw + pad_x * 2
    y1 = y0 + th + pad_y * 2
    draw.rounded_rectangle([x0, y0, x1, y1], radius=(y1 - y0) / 2, fill=fill)
    draw.text((x0 + pad_x, y0 + pad_y - 2), text, font=f, fill=PILL_TEXT)
    return y1

def render_slide(spec, page, total=7):
    im = make_background()
    d = ImageDraw.Draw(im)

    # eyebrow tick + label
    ty = 132
    d.line([(MARGIN, ty + 8), (MARGIN + 56, ty + 8)], fill=TEAL, width=4)
    d.text((MARGIN + 72, ty), spec["eyebrow"].upper(), font=F_EYEBROW, fill=TEAL)

    y = 246
    for line, color_key in spec["headline"]:
        color = {"white": WHITE, "teal": TEAL, "orange": ORANGE}[color_key]
        d.text((MARGIN, y), line, font=F_H1, fill=color)
        y += 76

    y += 24

    if spec.get("stat_single"):
        s = spec["stat_single"]
        color = {"teal": TEAL, "orange": ORANGE}[s["color"]]
        d.text((MARGIN, y), s["value"], font=F_STAT_1, fill=color)
        y += 128

    if spec.get("stat_columns"):
        cols = spec["stat_columns"]
        col_w = (RIGHT - MARGIN) / len(cols)
        for i, c in enumerate(cols):
            cx = MARGIN + i * col_w
            color = {"teal": TEAL, "orange": ORANGE}[c["color"]]
            d.text((cx, y), c["value"], font=F_STAT_2, fill=color)
        y += 104
        for i, c in enumerate(cols):
            cx = MARGIN + i * col_w
            d.text((cx, y), c["label_gray"], font=F_COLLBL, fill=GRAY)
            d.text((cx, y + 30), c["label_white"], font=font(24, True), fill=WHITE)
        y += 90

    y += 20
    max_w = RIGHT - MARGIN

    if spec.get("body_bright"):
        for line in wrap(d, spec["body_bright"], F_BODY, max_w):
            d.text((MARGIN, y), line, font=F_BODY, fill=BRIGHT)
            y += 44
        y += 26

    if spec.get("body_muted"):
        for line in wrap(d, spec["body_muted"], F_BODY, max_w):
            d.text((MARGIN, y), line, font=F_BODY, fill=GRAY)
            y += 44
        y += 10

    if spec.get("cta_pill"):
        y += 20
        rounded_pill(d, (MARGIN, y), spec["cta_pill"], F_PILL, TEAL)
        y += 100
        if spec.get("small_note"):
            for line in wrap(d, spec["small_note"], font(23, False), max_w):
                d.text((MARGIN, y), line, font=font(23, False), fill=GRAY)
                y += 34

    if spec.get("arcs"):
        draw_arcs(d)

    if spec.get("swipe"):
        d.text((MARGIN, 1198), "swipe  →", font=font(26, True), fill=TEAL)

    # footer
    d.line([(MARGIN, 1213), (RIGHT, 1213)], fill=RULE, width=2)
    d.text((MARGIN, 1270), "Christine Peng  ·  China's Clean Tech Exports", font=F_FOOT, fill=GRAY)
    page_str = f"{page}/{total}"
    pw = d.textlength(page_str, font=F_PAGE)
    d.text((RIGHT - pw, 1270), page_str, font=F_PAGE, fill=TEAL)

    return im

SLIDES = [
    dict(
        eyebrow="China's Clean Tech Exports",
        headline=[("Europe just", "white"), ("beat fossil fuel.", "teal")],
        body_muted="In 2025, wind and solar generated more of the EU's electricity than "
                    "coal, gas and oil combined — a first. Same data source behind my map: Ember.",
        swipe=True, arcs=True,
    ),
    dict(
        eyebrow="The milestone",
        headline=[("EU electricity,", "white"), ("2025", "teal")],
        stat_single=dict(value="30%", color="teal"),
        body_bright="wind + solar share of EU electricity in 2025 — versus 29% from "
                    "fossil fuels. Up from just 20% five years ago.",
        body_muted="Solar alone hit a record 369 TWh, up more than 20% for the fourth "
                   "year running.",
    ),
    dict(
        eyebrow="But the grid doesn't average",
        headline=[("Then came", "white"), ("the heatwave.", "orange")],
        body_muted="Weeks of record heat are hitting Europe right now. Solar is smashing "
                   "records by day — and the grid is still straining by night.",
    ),
    dict(
        eyebrow="This week, not a forecast",
        headline=[("Records at", "white"), ("both ends.", "orange")],
        stat_single=dict(value="€1,038/MWh", color="orange"),
        body_bright="Belgium's record power price this week — the same week German "
                    "solar hit 33–39% of the grid by day.",
        body_muted="France even cut nuclear output: its rivers ran too warm to cool "
                   "the reactors.",
    ),
    dict(
        eyebrow="Ember's own fix",
        headline=[("The fix is", "white"), ("batteries.", "teal")],
        body_bright="Ember's report says it directly: “the surging battery pipeline "
                    "can limit the EU's costly gas use.”",
        body_muted="Store the midday solar surplus. Discharge it at the evening peak. "
                   "That's the gap batteries close.",
    ),
    dict(
        eyebrow="Where those batteries come from",
        headline=[("My map already", "white"), ("shows this.", "teal")],
        stat_columns=[
            dict(value="43%", color="teal", label_gray="Europe's share", label_white="of BATTERIES"),
            dict(value="41%", color="teal", label_gray="Europe's share", label_white="of EVs"),
        ],
        body_muted="Batteries and EVs don't follow the panels to Africa — they follow "
                   "the grid that needs them most. Chinese battery makers landed 25+ GWh "
                   "of new European grid-storage orders in June alone.",
    ),
    dict(
        eyebrow="Two datasets, one grid",
        headline=[("See where", "white"), ("they're headed.", "teal")],
        body_muted="Flip the map to Batteries or EVs and Europe lights up. That's the "
                   "grid Ember just described, happening in real time.",
        cta_pill="chris-tine-wei.github.io/china-clean-tech-exports",
        small_note="Built with Mapbox GL + Scrollama + Python/pandas · Data: Ember (CC-BY-4.0)",
        arcs=True,
    ),
]

if __name__ == "__main__":
    imgs = []
    for i, spec in enumerate(SLIDES, start=1):
        im = render_slide(spec, i, len(SLIDES))
        im.save(f"slide-{i}.png")
        imgs.append(im.convert("RGB"))
        print("wrote", f"slide-{i}.png")
    imgs[0].save("2026-07-07-eu-battery-carousel.pdf", save_all=True, append_images=imgs[1:])
    print("wrote 2026-07-07-eu-battery-carousel.pdf")
