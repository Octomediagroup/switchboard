"""Draws the Switchboard app icon (original artwork) -> build/icon.png (1024x1024).

Run: python3 scripts/make-icon.py   (needs Pillow)
"""
from PIL import Image, ImageDraw, ImageFilter

S = 4096  # draw at 4x, then downsample for smooth edges
OUT = 1024


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))

# macOS icon grid: the tile is ~80% of the canvas, centred.
inset = int(S * 0.098)
tile = (inset, inset, S - inset, S - inset)
radius = int((tile[2] - tile[0]) * 0.225)

# Soft drop shadow
shadow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(shadow).rounded_rectangle((tile[0], tile[1] + int(S * 0.012), tile[2], tile[3] + int(S * 0.012)), radius, fill=(0, 0, 0, 120))
canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(S * 0.012)))

# Gradient tile
grad = Image.new("RGBA", (S, S))
gd = ImageDraw.Draw(grad)
top, bottom = (44, 50, 98), (13, 15, 30)
for y in range(S):
    t = min(1, max(0, (y - tile[1]) / (tile[3] - tile[1])))
    gd.line([(0, y), (S, y)], fill=lerp(top, bottom, t) + (255,))
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle(tile, radius, fill=255)
canvas.paste(grad, (0, 0), mask)

layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(layer)
w = tile[2] - tile[0]
left = tile[0] + int(w * 0.17)
right = tile[2] - int(w * 0.17)
row_h = int(w * 0.135)
gap = int(w * 0.075)
start_y = tile[1] + (w - (3 * row_h + 2 * gap)) // 2

rows = [
    ((70, 78, 120), (58, 64, 104)),
    ((129, 144, 255), (205, 211, 255)),  # the selected account
    ((70, 78, 120), (58, 64, 104)),
]
for i, (dot, bar) in enumerate(rows):
    y0 = start_y + i * (row_h + gap)
    y1 = y0 + row_h
    selected = i == 1
    if selected:
        # highlighted row background
        d.rounded_rectangle((left - int(w * 0.045), y0 - int(w * 0.03), right + int(w * 0.045), y1 + int(w * 0.03)), int(row_h * 0.42), fill=(129, 144, 255, 52))
        # indicator bar
        d.rounded_rectangle((left - int(w * 0.095), y0 + int(row_h * 0.12), left - int(w * 0.07), y1 - int(row_h * 0.12)), int(w * 0.02), fill=(129, 144, 255, 255))
    d.ellipse((left, y0, left + row_h, y1), fill=dot + (255,))
    bx0 = left + row_h + int(w * 0.06)
    bar_right = right if selected else right - int(w * (0.12 if i == 0 else 0.2))
    bh = int(row_h * 0.36)
    by0 = y0 + (row_h - bh) // 2
    d.rounded_rectangle((bx0, by0, bar_right, by0 + bh), bh // 2, fill=bar + (255,))

canvas.alpha_composite(layer)

# Subtle top highlight on the tile edge
hl = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(hl).rounded_rectangle(tile, radius, outline=(255, 255, 255, 40), width=int(S * 0.004))
canvas.alpha_composite(hl)

canvas.resize((OUT, OUT), Image.LANCZOS).save("build/icon.png")
print("wrote build/icon.png")
