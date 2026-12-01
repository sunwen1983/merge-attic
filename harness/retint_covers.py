"""Re-tint Merge Attic covers to the new retro-ornate style:
warm grade + candlelight vignette + double gold filigree frame with corner studs.
Backs up originals to ../audit/ first. Idempotent-ish: re-running on already-framed
covers would double the frame, so it refuses if a backup already exists."""
from PIL import Image, ImageDraw, ImageEnhance, ImageOps
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "..", "assets")
AUDIT = os.path.join(HERE, "..", "audit")
GOLD = (176, 125, 43)
GOLD_LT = (217, 164, 65)
DARK = (20, 10, 2)

for name in ["cover-1920x1080.png", "cover-800x1200.png", "cover-800x800.png"]:
    src = os.path.join(ASSETS, name)
    bak = os.path.join(AUDIT, name.replace("cover-", "cover-orig-"))
    if os.path.exists(bak):
        print(f"SKIP {name}: backup exists, already re-tinted")
        continue
    im = Image.open(src).convert("RGB")
    im.save(bak)
    W, H = im.size
    # 1) warm grade
    im = ImageEnhance.Color(im).enhance(1.07)
    im = ImageEnhance.Contrast(im).enhance(1.03)
    im = ImageEnhance.Brightness(im).enhance(0.98)
    # 2) candlelight vignette: dark warm edges, bright centre
    grad = Image.radial_gradient("L").resize((W, H))
    alpha = ImageOps.invert(grad).point(lambda v: int(v * 0.42))
    overlay = Image.new("RGB", (W, H), DARK)
    im.paste(overlay, (0, 0), alpha)
    # 3) double gold filigree frame + corner studs
    d = ImageDraw.Draw(im, "RGBA")
    o1, o2 = max(8, W // 160), max(20, W // 70)
    d.rectangle([o1, o1, W - o1, H - o1], outline=GOLD + (255,), width=max(4, W // 320))
    d.rectangle([o2, o2, W - o2, H - o2], outline=GOLD_LT + (255,), width=max(2, W // 640))
    r = max(9, W // 120)
    for cx, cy in [(o1, o1), (W - o1, o1), (o1, H - o1), (W - o1, H - o1)]:
        d.polygon([(cx, cy - r), (cx + r, cy), (cx, cy + r), (cx - r, cy)], fill=GOLD_LT + (255,))
        d.polygon([(cx, cy - r // 2), (cx + r // 2, cy), (cx, cy + r // 2), (cx - r // 2, cy)], fill=(255, 233, 168, 255))
    im.save(src)
    print(f"re-tinted {name} {W}x{H} (backup {os.path.basename(bak)})")
