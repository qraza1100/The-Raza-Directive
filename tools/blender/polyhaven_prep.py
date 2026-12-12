"""Prepare the downloaded Poly Haven (CC0) textures for the site. Plain Python (numpy + Pillow):

    python polyhaven_prep.py --src ../downloads/polyhaven/textures --www <wwwroot>/assets

Ground detail (environment.js multiplies these in near the camera, so the baked/painted colour is kept):
  env/detail_asphalt.webp        fine layer: asphalt_02 (aggregate, binder)
  env/detail_asphalt_coarse.webp coarse layer: aerial_asphalt_01 (patches, cracks, sealant)
  env/detail_grass.webp          fine layer: forrest_ground_01 (leaf litter, twigs, soil)
  env/detail_grass_coarse.webp   coarse layer: aerial_grass_rock (turf, stones)
  Each is a high-pass of the photo (photo / its own wrap-around blur), stored as 0.5 x multiplier.
PBR sets for surfaces (1024 px WebP): tex/concrete_worn_{albedo,normal,rough}.webp, tex/metal_plate_{...}.webp
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument("--src", required=True)
ap.add_argument("--www", required=True)
ap.add_argument("--n", type=int, default=1024)
args = ap.parse_args()
SRC, WWW, N = Path(args.src), Path(args.www), args.n
(WWW / "env").mkdir(parents=True, exist_ok=True)
(WWW / "tex").mkdir(parents=True, exist_ok=True)


def load(id_, key, mode="RGB"):
    return Image.open(SRC / id_ / f"{key}.jpg").convert(mode).resize((N, N), Image.LANCZOS)


def wrap_blur(a, sigma):
    """Gaussian blur with wrap-around (the textures tile), per channel, via FFT."""
    fy = np.fft.fftfreq(a.shape[0])[:, None]
    fx = np.fft.fftfreq(a.shape[1])[None, :]
    g = np.exp(-2 * (np.pi * sigma) ** 2 * (fx ** 2 + fy ** 2))
    if a.ndim == 2:
        return np.real(np.fft.ifft2(np.fft.fft2(a) * g))
    return np.stack([np.real(np.fft.ifft2(np.fft.fft2(a[..., c]) * g)) for c in range(a.shape[2])], -1)


def highpass(id_, name, sigma, gain=1.0):
    a = np.asarray(load(id_, "diffuse")).astype(np.float64) / 255.0
    a = a ** 2.2                                            # to linear before dividing
    m = a / np.maximum(wrap_blur(a, sigma), 1e-3)
    lum = m.mean(-1, keepdims=True)
    m = 1.0 + (m - 1.0) * gain
    m = m * 0.85 + lum * 0.15                               # mostly keep the photo's own hue shifts
    out = np.clip(m * 0.5, 0, 1)
    Image.fromarray((out * 255 + 0.5).astype(np.uint8), "RGB").save(WWW / "env" / name, "WEBP", quality=88, method=6)
    print("DETAIL", name, round(float(m.std()), 3))


highpass("asphalt_02", "detail_asphalt.webp", 40, 1.0)
highpass("aerial_asphalt_01", "detail_asphalt_coarse.webp", 90, 1.1)
highpass("forrest_ground_01", "detail_grass.webp", 40, 0.9)
highpass("aerial_grass_rock", "detail_grass_coarse.webp", 90, 1.0)

for id_, name in (("concrete_floor_worn_001", "concrete_worn"), ("metal_plate", "metal_plate")):
    load(id_, "diffuse").save(WWW / "tex" / f"{name}_albedo.webp", "WEBP", quality=86, method=6)
    load(id_, "nor_gl").save(WWW / "tex" / f"{name}_normal.webp", "WEBP", quality=90, method=6)
    load(id_, "rough", "L").save(WWW / "tex" / f"{name}_rough.webp", "WEBP", quality=88, method=6)
    print("PBR", name)
