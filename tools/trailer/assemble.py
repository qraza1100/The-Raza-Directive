"""Cut the captured shots to the beat and encode the trailer.

    python assemble.py --frames frames --audio trailer_audio.wav --out ../../exports/trailer-30s.mp4

Each output frame (30 fps) is taken from the shot edl.json assigns to that moment (1:1 speed). On top: a 2.39:1
letterbox, white flashes on the drops, a punch-in zoom on hit cuts, a fade in, and the title on the last impact.
"""
import argparse
import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ap = argparse.ArgumentParser()
ap.add_argument("--frames", default="frames")
ap.add_argument("--audio", default="trailer_audio.wav")
ap.add_argument("--out", default="../../exports/trailer-30s.mp4")
ap.add_argument("--work", default="out_frames")
args = ap.parse_args()
E = json.loads(Path("edl.json").read_text())
FPS, B = E["fps"], E["beat"]
W, H = 1920, 1080
BAR = int((H - W / 2.39) / 2)
FR = Path(args.frames)
WORK = Path(args.work)
shutil.rmtree(WORK, ignore_errors=True)
WORK.mkdir(parents=True)
avail = {}
for p in FR.glob("s*_*.jpg"):
    sc, fi = p.stem[1:].split("_")
    avail.setdefault(int(sc), {})[int(fi)] = p

DROPS = {52: 0.85, 66: 1.0}                   # beat -> flash strength (none on drop 1: it lands mid-shot, on the jet pass)
HITS = {c["in"] for c in E["cuts"]}             # every cut gets a small punch-in when it sits in a drop
font_big = ImageFont.truetype("C:/Windows/Fonts/bahnschrift.ttf", 92)
font_small = ImageFont.truetype("C:/Windows/Fonts/bahnschrift.ttf", 30)


def source(t):
    for c in E["cuts"]:
        if c["in"] - 1e-6 <= t < c["out"] - 1e-6:
            st = c["src"] + (t - c["in"])
            # src_end: the film changes shot just after this point; ease the cut's last 0.6 s so it ends there
            # instead of showing a few frames of the next shot (a blink before the trailer's own cut)
            if c.get("src_end"):
                end = c["src"] + (c["out"] - c["in"])
                if end > c["src_end"] and st > c["src_end"] - 0.6:
                    st = (c["src_end"] - 0.6) + (st - (c["src_end"] - 0.6)) * 0.6 / (end - (c["src_end"] - 0.6))
            frames = avail.get(c["scene"], {})
            want = int(round(st * FPS))
            if want in frames:
                return frames[want], c
            if frames:
                k = min(frames, key=lambda f: abs(f - want))
                return frames[k], c
    return None, None


def title(img, k):
    """Name and title under it, tracked out, fading in from the title hit."""
    a = min(1.0, max(0.0, k))
    if a <= 0:
        return img
    ov = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    name = "S Y E D   Q A I M   R A Z A"
    sub = "SOFTWARE ENGINEER  ·  TECHNICAL DIRECTOR, GAME DEVELOPMENT"
    wn = d.textlength(name, font=font_big)
    ws = d.textlength(sub, font=font_small)
    y = H // 2 - 70
    d.text(((W - wn) / 2, y), name, font=font_big, fill=(244, 238, 226, int(255 * a)))
    d.text(((W - ws) / 2, y + 128), sub, font=font_small, fill=(214, 200, 176, int(230 * a)))
    base = img.convert("RGBA")
    dim = Image.new("RGBA", img.size, (0, 0, 0, int(110 * a)))
    return Image.alpha_composite(Image.alpha_composite(base, dim), ov).convert("RGB")


n = int(round(E["duration"] * FPS))
missing = 0
for k in range(n):
    t = k / FPS
    p, cut = source(t)
    if p is None:
        img = Image.new("RGB", (W, H)); missing += 1
    else:
        img = Image.open(p).convert("RGB")
        if img.size != (W, H):
            img = img.resize((W, H), Image.LANCZOS)
    beat = t / B
    # punch-in at hit cuts inside the drops (6 frames from 1.06 to 1.0)
    if cut is not None:
        since = t - cut["in"]
        in_drop = 16 <= cut["in"] / B < 48 or 52 <= cut["in"] / B < 66
        if in_drop and since < 6 / FPS:
            z = 1.0 + 0.06 * (1 - since / (6 / FPS)) ** 2
            cw, ch = int(W / z), int(H / z)
            img = img.crop(((W - cw) // 2, (H - ch) // 2, (W - cw) // 2 + cw, (H - ch) // 2 + ch)).resize((W, H), Image.LANCZOS)
    arr = np.asarray(img).astype(np.float32)
    # white flash on the drops, 4 frames
    for db, s in DROPS.items():
        dt_ = t - db * B
        if 0 <= dt_ < 4 / FPS:
            f = s * (1 - dt_ / (4 / FPS)) ** 1.5
            arr = arr * (1 - f) + 255 * f
    # drop 1 lands in the middle of the birch-stand pass: the picture stays on the camera's follow (no black gap, no
    # flash); the music alone drops out and hits there
    # fade in, fade out
    arr *= min(1.0, t / 0.6) * min(1.0, (E["duration"] - t) / 0.5)
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    if t >= 66 * B:
        img = title(img, (t - 66 * B) / 0.5)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, BAR], fill=(0, 0, 0))
    d.rectangle([0, H - BAR, W, H], fill=(0, 0, 0))
    img.save(WORK / f"f{k:05d}.jpg", quality=94)
print(f"ASSEMBLE {n} frames, {missing} missing")

out = Path(args.out)
out.parent.mkdir(parents=True, exist_ok=True)
cmd = ["ffmpeg", "-y", "-v", "error", "-framerate", str(FPS), "-i", str(WORK / "f%05d.jpg"), "-i", args.audio,
       "-c:v", "libx264", "-preset", "slow", "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
       "-af", "volume=-1.2dB", "-c:a", "aac", "-b:a", "256k", "-shortest", str(out)]
subprocess.run(cmd, check=True)
print(f"TRAILER {out.resolve()} {out.stat().st_size // 1024} KB")
