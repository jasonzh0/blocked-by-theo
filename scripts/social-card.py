# Run from the repo root: uv run --with pillow python scripts/social-card.py
# The homepage's social card repeats its headline: the visitor is crossed out, Theo is not.
from PIL import Image, ImageDraw

from artwork import PAPER, PUBLIC, RED, text, theo, visitor

S = 3
F = 232 * S
card = Image.new("RGB", (1200 * S, 630 * S), PAPER)
draw = ImageDraw.Draw(card)

x0, first, second = 58 * S, 278 * S, 464 * S
x = text(draw, x0, first, F, "blocked")
visitor(card, x + 0.1 * F + 0.4 * F, first - 0.3 * F, 0.4 * F)
x = text(draw, x0, second, F, "by")
r = 0.36 * F
theo(card, x + 0.13 * F + r, second - 0.305 * F, r, PAPER)
x = text(draw, x + 0.13 * F + 2 * r + 0.07 * F, second, F, "@theo", RED)
text(draw, x, second, F, "?")
text(draw, 64 * S, 572 * S, 30 * S, "blockedbytheo.com", "#6c675d", -0.01, 800, 100)
card.resize((1200, 630), Image.Resampling.LANCZOS).save(PUBLIC / "og.png", optimize=True)
