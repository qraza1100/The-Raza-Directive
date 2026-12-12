"""Tileable detail textures for close-up ground (plain Python + numpy + Pillow):

    python detail_tex.py --out <wwwroot>/assets/env

detail_grass.webp    grass blades, clover, soil and pebbles, for the terrain near the camera
detail_asphalt.webp  asphalt aggregate, binder, fine cracks and sealed joints, for runway, taxiways and apron
Both are detail *multipliers* centred on mid grey (128 = no change), so they add grain to the baked or painted
colour without shifting it; the app fades them out with distance (environment.js).
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

from textures import fbm, pnoise, smooth


def voronoi_edges(n, cells, seed):
    """Periodic Voronoi F2 - F1 (pixels) on a jittered grid: each pixel only checks its 3x3 neighbour cells."""
    g = max(2, int(round(np.sqrt(cells))))
    size = n / g
    rng = np.random.default_rng(seed)
    jit = rng.uniform(0, 1, (g, g, 2)) * size
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    cy, cx = (yy // size).astype(int), (xx // size).astype(int)
    f1 = np.full((n, n), 1e9, np.float32)
    f2 = np.full((n, n), 1e9, np.float32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            ny, nx = (cy + dy) % g, (cx + dx) % g
            py = (cy + dy) * size + jit[ny, nx, 0]
            px = (cx + dx) * size + jit[ny, nx, 1]
            d = np.sqrt((yy - py) ** 2 + (xx - px) ** 2)
            f2 = np.where(d < f1, f1, np.minimum(f2, d))
            f1 = np.minimum(f1, d)
    return f2 - f1

ap = argparse.ArgumentParser()
ap.add_argument("--out", required=True)
ap.add_argument("--n", type=int, default=1024)
args = ap.parse_args()
OUT = Path(args.out)
N = args.n


def save(name, rgb):
    """rgb is a multiplier around 1.0; stored as 0.5 * m (so 128 = neutral)."""
    img = np.clip(rgb * 0.5, 0, 1)
    Image.fromarray((img * 255 + 0.5).astype(np.uint8), "RGB").save(OUT / name, "WEBP", quality=86, method=6)
    print("TEX", OUT / name)


# ---- grass: blades (stretched noise at several angles), clover clumps, soil showing through, pebbles ----------
blades = np.zeros((N, N))
for k, (ax, ay) in enumerate(((0.12, 1.0), (1.0, 0.14), (0.4, 1.0), (1.0, 0.35))):
    blades += pnoise(N, 2.2, 11 + k, aniso=(ax, ay))
blades = blades / 4
clumps = fbm(N, 40, 21, 4)
soil = smooth(0.58, 0.72, fbm(N, 90, 31, 4)) * (1 - smooth(0.4, 0.6, clumps))
peb = np.zeros((N, N))     # (cell-edge "pebbles" read as cracks in turf: left out)
lum = 0.72 + 0.62 * (blades - 0.5) * 2.2 + 0.18 * (clumps - 0.5)
grass = np.stack([lum * 0.97, lum * 1.03, lum * 0.92], -1)
dirt = np.stack([1.05 + 0 * lum, 0.92 + 0 * lum, 0.78 + 0 * lum], -1) * (0.85 + 0.3 * pnoise(N, 3, 51))[..., None]
m = grass * (1 - soil[..., None]) + dirt * soil[..., None]
m = m * (1 - 0.35 * peb[..., None]) + 0.35 * peb[..., None] * 1.35
m *= (1.0 + 0.25 * (fbm(N, 160, 61, 3) - 0.5))[..., None]
save("detail_grass.webp", m / m.mean() * 1.0)

# ---- asphalt: aggregate stones in dark binder, a little polish, hairline cracks, sealed joints --------------------
agg = voronoi_edges(N, 5200, 71)                         # small stones: bright cores, dark gaps
stones = smooth(0.4, 2.6, agg)
tone = pnoise(N, 1.6, 73)                                 # each stone a slightly different grey
lum = 0.72 + 0.42 * stones * (tone - 0.2) + 0.12 * (pnoise(N, 0.8, 75) - 0.5)
cracks = smooth(1.6, 0.0, voronoi_edges(N, 14, 77)) * smooth(0.45, 0.62, fbm(N, 120, 79, 3))
lum *= 1 - 0.55 * cracks
seal = smooth(4.0, 0.5, np.abs(((np.arange(N)[None, :] + 23 * np.sin(np.arange(N)[:, None] / 37)) % 512) - 256))
lum = lum * (1 - 0.22 * seal) + 0.0
lum *= 1.0 + 0.18 * (fbm(N, 180, 81, 3) - 0.5)
asp = np.stack([lum, lum * 1.0, lum * 1.03], -1)
save("detail_asphalt.webp", asp / asp.mean())
