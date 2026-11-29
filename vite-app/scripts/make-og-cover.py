#!/usr/bin/env python3
"""Generate the 1200x630 social preview image (Open Graph cover).

Run from vite-app/:  python3 scripts/make-og-cover.py
Requires Pillow:     python3 -m pip install --user Pillow

Colours are the DSP scheme used across the site (tailwind.config.js `dsp`).
Keep the wording in step with the landing hero: this is what people see when
the link is shared on WhatsApp, Facebook or LinkedIn.
"""
from PIL import Image, ImageDraw, ImageFilter, ImageFont
import os

W, H = 1200, 630
BASE = (11, 31, 54)        # #0b1f36 hero base
NAVY_DEEP = (14, 42, 71)   # #0e2a47
NAVY = (23, 32, 74)        # #17204a
ACCENT = (176, 82, 47)     # #b0522f
TINT = (229, 164, 136)     # #e5a488
MUTED = (159, 176, 206)    # #9fb0ce
WHITE = (255, 255, 255)

SANS_BOLD = [
    "/usr/share/fonts/opentype/inter/InterDisplay-Bold.otf",
    "/usr/share/fonts/opentype/inter/Inter-Bold.otf",
    "/System/Library/Fonts/HelveticaNeue.ttc",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
]
SANS = [
    "/usr/share/fonts/opentype/inter/Inter-Medium.otf",
    "/usr/share/fonts/opentype/inter/Inter-Regular.otf",
    "/System/Library/Fonts/Helvetica.ttc",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
]
SERIF_ITALIC = [
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Italic.ttf",
    "/System/Library/Fonts/Supplemental/Times New Roman Italic.ttf",
]
SERIF = [
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf",
    "/System/Library/Fonts/Supplemental/Times New Roman.ttf",
]


def font(candidates, size):
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except (OSError, ValueError):
                continue
    return ImageFont.load_default()


img = Image.new("RGB", (W, H), BASE)

# Soft light from the top right, as on the landing hero.
glow = Image.new("RGB", (W, H), BASE)
ImageDraw.Draw(glow).ellipse([560, -420, 1500, 360], fill=(30, 62, 104))
img = Image.blend(img, glow.filter(ImageFilter.GaussianBlur(170)), 0.8)
draw = ImageDraw.Draw(img)

# Accent rule along the top edge.
draw.rectangle([0, 0, W, 8], fill=ACCENT)

# Brand mark: navy square, terracotta-tint letter.
draw.rounded_rectangle([80, 78, 140, 138], radius=14, fill=NAVY, outline=(60, 72, 120))
draw.text((110, 108), "A", font=font(SANS_BOLD, 36), fill=TINT, anchor="mm")
draw.text((160, 108), "ASOS", font=font(SANS_BOLD, 32), fill=WHITE, anchor="lm")

draw.text((80, 222), "WHATSAPP AGENTS FOR YOUR BUSINESS", font=font(SANS, 20), fill=MUTED)

draw.text((80, 262), "Build your own", font=font(SERIF, 84), fill=WHITE)
draw.text((80, 350), "WhatsApp agent.", font=font(SERIF, 84), fill=WHITE)
draw.text((80, 440), "No prompt writing.", font=font(SERIF_ITALIC, 60), fill=TINT)

draw.text((80, 548), "Pick a ready-made agent  ·  Test it in a sandbox  ·  Publish to your number",
          font=font(SANS, 24), fill=MUTED)

out = os.path.join(os.path.dirname(__file__), "..", "public", "og-cover.png")
img.save(os.path.normpath(out), "PNG", optimize=True)
print("wrote", os.path.normpath(out), img.size)
