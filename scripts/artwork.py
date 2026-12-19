"""Shared drawing for the generated images. The visitor is the one who gets blocked, so the
prohibition sign always goes over the silhouette. Theo's portrait is never crossed out."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
FONT = PUBLIC / "fonts" / "archivo.woff2"

INK = "#0d0d0c"
PAPER = "#f3f0e8"
PAPER2 = "#e6e1d4"
RED = "#ff2d20"


def font(size, weight=900, width=64):
    face = ImageFont.truetype(str(FONT), round(size))
    face.set_variation_by_axes([weight, width])
    return face


def text(draw, x, y, size, value, fill=INK, tracking=-0.035, weight=900, width=64):
    """Draws `value` with its baseline at y, one glyph at a time so tracking applies. Returns the end x."""
    face = font(size, weight, width)
    for ch in value:
        draw.text((x, y), ch, font=face, fill=fill, anchor="ls")
        x += face.getlength(ch) + size * tracking
    return x


def measure(size, value, tracking=-0.035, weight=900, width=64):
    face = font(size, weight, width)
    return sum(face.getlength(ch) for ch in value) + size * tracking * (len(value) - 1)


def _disc(size):
    mask = Image.new("L", (size, size))
    ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
    return mask


def visitor(image, cx, cy, r, accent=RED, crossed=True):
    """The silhouette from public/you.svg: a light disc and an ink figure in an accent ring."""
    u = r / 50
    size = round(2 * r)
    art = Image.new("RGB", (size, size), PAPER2)
    draw = ImageDraw.Draw(art)
    draw.ellipse((35 * u, 27 * u, 65 * u, 57 * u), fill=INK)
    draw.ellipse((20 * u, 59 * u, 80 * u, 113 * u), fill=INK)
    image.paste(art, (round(cx - r), round(cy - r)), _disc(size))
    draw = ImageDraw.Draw(image)
    ring = 11 * u
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=accent, width=round(ring))
    if crossed:
        d = (r - ring / 2) * 0.7071
        draw.line((cx - d, cy - d, cx + d, cy + d), fill=accent, width=round(ring))


def theo(image, cx, cy, r, edge=PAPER):
    """Theo's grayscale portrait, clear of any sign, in an ink ring with a gap that separates it from
    whatever it overlaps."""
    size = round(2 * r)
    with Image.open(PUBLIC / "theo.jpg") as source:
        face = ImageEnhance.Contrast(source.convert("L")).enhance(1.12)
        portrait = ImageOps.fit(face, (size, size), method=Image.Resampling.LANCZOS)
    draw = ImageDraw.Draw(image)
    gap, line = 0.09 * r, 0.06 * r
    outer = r + gap + line
    draw.ellipse((cx - outer, cy - outer, cx + outer, cy + outer), fill=edge)
    draw.ellipse((cx - r - line, cy - r - line, cx + r + line, cy + r + line), fill=INK)
    image.paste(portrait.convert("RGB"), (round(cx - r), round(cy - r)), _disc(size))


def check(image, cx, cy, r, accent):
    draw = ImageDraw.Draw(image)
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=accent)
    u = r / 52
    points = [(cx - 22 * u, cy + 2 * u), (cx - 6 * u, cy + 18 * u), (cx + 24 * u, cy - 16 * u)]
    draw.line(points, fill="white", width=round(11 * u), joint="curve")
