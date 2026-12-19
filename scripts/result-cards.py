# Run from the repo root: uv run --with pillow python scripts/result-cards.py
# Writes both result templates. src/cards.mjs stamps the handle onto them at x 64, rows 526 to 590.
import string
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from artwork import INK, PUBLIC, RED, check, measure, text, theo, visitor

S = 2
CARDS = {
    "blocked": dict(bg="#f3f0e8", accent=RED, tag="BADGE OF HONOR", lines=("blocked", "by theo."), size=214),
    "free": dict(bg="#eef4ff", accent="#245aff", tag="UNDER THE RADAR", lines=("not blocked", "yet."), size=172),
}

for name, card in CARDS.items():
    blocked = name == "blocked"
    accent = card["accent"]
    # The handle renderer reads the background from the first pixel, so nothing is drawn there.
    im = Image.new("RGB", (1200 * S, 630 * S), card["bg"])
    draw = ImageDraw.Draw(im)
    text(draw, 64 * S, 92 * S, 24 * S, card["tag"], accent, 0.12, 800, 100)
    size = card["size"] * S
    text(draw, 58 * S, 292 * S, size, card["lines"][0])
    text(draw, 58 * S, 448 * S, size, card["lines"][1], accent)

    # The visitor carries the verdict. Theo appears beside them as the one who decides.
    visitor(im, 930 * S, 252 * S, 168 * S, accent, crossed=blocked)
    theo(im, 1062 * S, 382 * S, 66 * S, card["bg"])
    if not blocked:
        check(im, 1052 * S, 128 * S, 46 * S, accent)

    for a in range(0, 1200, 24):
        draw.line((a * S, 488 * S, (a + 12) * S, 488 * S), fill="#a39d92", width=2 * S)
    site = "blockedbytheo.com"
    text(draw, 1136 * S - measure(34 * S, site, -0.01, 800, 100), 575 * S, 34 * S, site, INK, -0.01, 800, 100)
    im.resize((1200, 630), Image.Resampling.LANCZOS).quantize(224).save(PUBLIC / (name + ".png"))

# Monospaced handle glyphs, 30x64 each, kept out of the Worker. They need macOS Menlo, so other
# systems keep the checked-in public/handles.png.
MENLO = Path("/System/Library/Fonts/Menlo.ttc")
if MENLO.exists():
    chars = "@" + string.ascii_letters + string.digits + "_"
    im = Image.new("L", (30 * len(chars) * S, 64 * S))
    draw = ImageDraw.Draw(im)
    face = ImageFont.truetype(str(MENLO), 46 * S, index=1)
    for i, c in enumerate(chars):
        draw.text(((i * 30 + 15) * S, 48 * S), c, font=face, anchor="ms", fill=255)
    im.resize((30 * len(chars), 64), Image.Resampling.LANCZOS).save(PUBLIC / "handles.png")
else:
    print("Menlo not found: kept public/handles.png")
