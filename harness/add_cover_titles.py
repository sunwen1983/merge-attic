#!/usr/bin/env python3
"""Build the 3 CrazyGames portal covers for Merge Attic from the AI cover art.
Adds a wooden-sign title banner ('Merge Attic / COZY ANTIQUE SHOP') at the top,
matching the in-game header sign. Sizes: 1920x1080, 800x1200, 800x800."""
import sys
from PIL import Image, ImageDraw, ImageFont

SRC = "/home/hatch/workspace/merge-mart/assets/media-generation-cover-art-16x9-0-0bc5c1da-c96f-4e5c-94c5-d6740cac6223.png"
OUT = "/home/hatch/workspace/merge-mart/assets"
FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

def font(sz):
    return ImageFont.truetype(FONT_BOLD, sz)

def center_crop(img, tw, th):
    """Crop img to the target aspect ratio (center), then resize to tw x th."""
    sw, sh = img.size
    ta = tw / th
    sa = sw / sh
    if sa > ta:  # too wide: crop width
        nw = int(sh * ta)
        x0 = (sw - nw) // 2
        img = img.crop((x0, 0, x0 + nw, sh))
    else:        # too tall: crop height
        nh = int(sw / ta)
        y0 = (sh - nh) // 2
        img = img.crop((0, y0, sw, y0 + nh))
    return img.resize((tw, th), Image.LANCZOS)

def add_title(img, title_px, sub_px):
    d = ImageDraw.Draw(img, "RGBA")
    W, H = img.size
    # Wooden sign banner across the top.
    bw = int(W * 0.62)
    bh = int(title_px * 1.15 + sub_px * 1.1 + 34)
    bx0 = (W - bw) // 2
    by0 = int(H * 0.045)
    d.rounded_rectangle([bx0, by0, bx0 + bw, by0 + bh], radius=int(bh * 0.22),
                        fill=(107, 68, 35, 235), outline=(232, 192, 122, 255), width=max(3, title_px // 28))
    # Two small nail dots.
    r = max(4, title_px // 22)
    for nx in (bx0 + 26, bx0 + bw - 26):
        d.ellipse([nx - r, by0 + bh // 2 - r, nx + r, by0 + bh // 2 + r], fill=(232, 192, 122, 255))
    tf, sf = font(title_px), font(sub_px)
    tb = d.textbbox((0, 0), "Merge Attic", font=tf)
    tw = tb[2] - tb[0]
    d.text(((W - tw) / 2, by0 + 10), "Merge Attic", font=tf, fill=(255, 238, 201, 255))
    sb = d.textbbox((0, 0), "C O Z Y   A N T I Q U E   S H O P", font=sf)
    sw = sb[2] - sb[0]
    d.text(((W - sw) / 2, by0 + 10 + title_px * 1.05), "C O Z Y   A N T I Q U E   S H O P",
           font=sf, fill=(232, 192, 122, 255))
    return img

def main():
    art = Image.open(SRC).convert("RGB")
    print("source:", art.size)
    jobs = [
        ("cover-1920x1080.png", 1920, 1080, 118, 40),
        ("cover-800x1200.png", 800, 1200, 84, 28),
        ("cover-800x800.png", 800, 800, 84, 28),
    ]
    for name, w, h, tp, sp in jobs:
        img = center_crop(art, w, h)
        img = add_title(img, tp, sp)
        img.save(f"{OUT}/{name}")
        print("wrote", name, img.size)

if __name__ == "__main__":
    main()
