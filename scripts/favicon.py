"""Build the tab icon from the crossed-out visitor in the homepage headline."""

from PIL import Image, ImageDraw

from artwork import PUBLIC, visitor

SIZES = (16, 24, 32, 48, 64, 128, 256)


def build_icon():
    # Draw at high resolution so the ring and slash stay smooth at tab sizes. The ring is drawn
    # heavier than on the page so it survives the smallest sizes.
    icon = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    art = Image.new("RGB", (1024, 1024))
    visitor(art, 512, 512, 512)
    draw = ImageDraw.Draw(art)
    draw.ellipse((0, 0, 1023, 1023), outline="#ff2d20", width=150)
    draw.line((180, 180, 844, 844), fill="#ff2d20", width=150)
    mask = Image.new("L", icon.size)
    ImageDraw.Draw(mask).ellipse((0, 0, 1023, 1023), fill=255)
    icon.paste(art, (0, 0), mask)
    icon.save(PUBLIC / "favicon.ico", sizes=[(size, size) for size in SIZES])


if __name__ == "__main__":
    build_icon()
