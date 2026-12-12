"""Military finishes for vehicles_build.py (plain Python): python camo_tex.py
Writes build/tex/{camo,canvas,sandbag}_{albedo,normal,orm}.png in textures.py's format:
  camo     woodland disruptive pattern (olive drab, dark green, brown, black), matte paint, chipped edges, dust
  canvas   khaki tarpaulin with weave and sag stains
  sandbag  hessian weave, dusty
"""
import numpy as np

import textures as T
from textures import fbm, pnoise, save, smooth, normal_from_height

N = 1024


def camo():
    olive = T.srgb((84, 88, 58))
    green = T.srgb((52, 62, 40))
    brown = T.srgb((92, 76, 52))
    black = T.srgb((34, 34, 30))
    a = np.zeros((N, N, 3)) + olive
    for k, (col, th, px) in enumerate(((green, 0.55, 150), (brown, 0.6, 130), (black, 0.66, 110))):
        m = smooth(th - 0.015, th + 0.015, fbm(N, px, 300 + k * 17, 4))
        a = a * (1 - m[..., None]) + col * m[..., None]
    grain = (pnoise(N, 1.5, 401) - 0.5) * 0.06
    dust = fbm(N, 220, 411, 3)
    a = a * (1 + grain[..., None]) * (0.92 + 0.12 * dust[..., None])
    chips = smooth(0.74, 0.8, fbm(N, 6, 421, 3)) * smooth(0.55, 0.7, fbm(N, 90, 431, 2))
    a = a * (1 - chips[..., None]) + T.srgb((70, 68, 62)) * chips[..., None]
    h = 0.6 * fbm(N, 3, 441, 3) - 0.4 * chips
    rough = 0.72 + 0.12 * dust - 0.2 * chips
    save("camo", a, normal_from_height(h, 1.4), rough, 0.15 * chips)


def canvas():
    weave = (np.sin(np.arange(N)[None, :] * 2 * np.pi / 3.2) * np.sin(np.arange(N)[:, None] * 2 * np.pi / 3.2))
    base = T.srgb((112, 102, 72))
    stain = fbm(N, 160, 501, 4)
    a = np.zeros((N, N, 3)) + base
    a *= (0.86 + 0.2 * stain[..., None]) * (1 + 0.04 * weave[..., None])
    save("canvas", a, normal_from_height(0.3 * weave + 0.6 * fbm(N, 40, 511, 3), 1.2), 0.9 + 0 * stain, 0 * stain)


def sandbag():
    weave = (np.sin(np.arange(N)[None, :] * 2 * np.pi / 5.0) + np.sin(np.arange(N)[:, None] * 2 * np.pi / 5.0)) * 0.5
    base = T.srgb((134, 118, 86))
    dirt = fbm(N, 120, 601, 4)
    a = np.zeros((N, N, 3)) + base
    a *= (0.8 + 0.28 * dirt[..., None]) * (1 + 0.05 * weave[..., None])
    save("sandbag", a, normal_from_height(0.4 * weave + 0.5 * fbm(N, 25, 611, 3), 1.6), 0.95 + 0 * dirt, 0 * dirt)


camo()
canvas()
sandbag()
print("CAMO textures written")
