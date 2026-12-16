"""Turn a video of yourself (taking glasses off, putting shades on, turning) into the scroll-played figure.

python make_sequence.py [video]      default: tools/downloads/photo/performance.mp4
python make_sequence.py folder       still poses instead (01.png, 02.png ...): they dissolve into each other

Cuts you out of every frame on this PC, adds the red back light and writes
wwwroot/assets/poster/seq/*.webp plus seq.json. The landing page then plays it as you scroll.
Run with --off to remove the sequence and go back to the still photo.
"""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

from make_assets import OUT, PHOTO, matte, relight, smoothstep

FRAMES = 144
HEIGHT = 1100


def cut_out(photo):
    alpha = matte(photo)
    rgb = relight(np.asarray(photo, np.float32) / 255, alpha)
    fade = 1 - smoothstep(0.88, 1.0, np.linspace(0, 1, alpha.shape[0], dtype=np.float32))[:, None]
    return Image.fromarray((np.dstack([rgb, alpha * fade]) * 255).round().astype(np.uint8), "RGBA")


def from_stills(folder):
    """Each pose holds, then dissolves into the next, in file-name order."""
    paths = sorted(p for p in folder.iterdir() if p.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp"))
    if len(paths) < 2:
        sys.exit(f"put at least two pose pictures in {folder}")
    poses = []
    for path in paths:
        photo = Image.open(path).convert("RGB")
        photo = photo.resize((round(photo.width * HEIGHT / photo.height), HEIGHT), Image.LANCZOS)
        poses.append(cut_out(photo))
    size = (max(p.width for p in poses), HEIGHT)
    for i, pose in enumerate(poses):
        poses[i] = Image.new("RGBA", size)
        poses[i].paste(pose, ((size[0] - pose.width) // 2, 0))
    frames = []
    for n in range(FRAMES):
        at = n / (FRAMES - 1) * (len(poses) - 1)
        i = min(int(at), len(poses) - 2)
        mix = float(smoothstep(0.3, 0.7, at - i))
        frames.append(Image.blend(poses[i], poses[i + 1], mix))
    return frames


def from_video(video):
    with tempfile.TemporaryDirectory() as tmp:
        probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(video)],
                               capture_output=True, text=True, check=True)
        rate = FRAMES / float(probe.stdout)
        subprocess.run(["ffmpeg", "-v", "error", "-i", str(video), "-vf", f"fps={rate:.4f},scale=-2:'min({HEIGHT},ih)'",
                        "-frames:v", str(FRAMES), f"{tmp}/%03d.png"], check=True)
        frames = []
        for n, path in enumerate(sorted(Path(tmp).glob("*.png")), 1):
            frames.append(cut_out(Image.open(path).convert("RGB")))
            print(f"\rframe {n}", end="", flush=True)
    return frames


def build(source):
    frames = from_stills(source) if source.is_dir() else from_video(source)
    # one crop for every frame, so the figure stays put while it moves
    boxes = [f.getchannel("A").point(lambda a: 255 if a > 12 else 0).getbbox() for f in frames]
    box = (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))
    shutil.rmtree(OUT / "seq", ignore_errors=True)
    (OUT / "seq").mkdir(parents=True)
    for i, frame in enumerate(frames):
        frame.crop(box).save(OUT / "seq" / f"{i:03d}.webp", quality=82, method=4)
    frames[-1].crop(box).save(OUT / "still.webp", quality=90, method=6)   # the film's engage page
    write_index(len(frames), box[2] - box[0], box[3] - box[1])


def write_index(count, width=0, height=0):
    (OUT / "seq.json").write_text(json.dumps({"count": count, "width": width, "height": height}), encoding="utf-8")
    print(f"\nsequence: {count} frames")


if __name__ == "__main__":
    if sys.argv[1:] == ["--off"]:
        shutil.rmtree(OUT / "seq", ignore_errors=True)
        write_index(0)
    else:
        build(Path(sys.argv[1]) if sys.argv[1:] else PHOTO.parent / "performance.mp4")
