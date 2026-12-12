"""Tileable PBR texture sets for the hangar (numpy + Pillow; no Blender needed).

    python textures.py [out_dir]

Every pattern is built from periodic pieces (FFT-filtered noise, np.roll gradients, stripe periods that divide the
size), so each image tiles without a seam. Per set: <name>_albedo.png (sRGB), <name>_normal.png (OpenGL, +Y up, as
glTF and Blender expect) and <name>_orm.png (R = 1, G = roughness, B = metalness, glTF channel layout).
"""

import sys
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent / "build" / "tex"


def pnoise(n, px, seed, aniso=(1.0, 1.0)):
    """Periodic gaussian-filtered noise, ~0..1. px = feature size in pixels; aniso stretches (x, y)."""
    rng = np.random.default_rng(seed)
    white = rng.standard_normal((n, n))
    fy = np.fft.fftfreq(n)[:, None]
    fx = np.fft.fftfreq(n)[None, :]
    filt = np.exp(-((fx * px * aniso[0]) ** 2 + (fy * px * aniso[1]) ** 2) * 2.0)
    out = np.real(np.fft.ifft2(np.fft.fft2(white) * filt))
    out = (out - out.mean()) / (out.std() + 1e-9)
    return np.clip(out * 0.18 + 0.5, 0, 1)


def fbm(n, px, seed, octaves=4, aniso=(1.0, 1.0)):
    acc, amp, tot = np.zeros((n, n)), 1.0, 0.0
    for i in range(octaves):
        acc += pnoise(n, px / 2 ** i, seed + i * 97, aniso) * amp
        tot += amp
        amp *= 0.5
    return acc / tot


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def normal_from_height(h, strength):
    """h[row, col]; u = col (right), v = up (= -row). Normal ~ (-dh/du, -dh/dv, 1); dh/dv = -dh/drow."""
    dcol = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2
    drow = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 2
    n = np.dstack([-dcol * strength, drow * strength, np.ones_like(h)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n


def srgb(c):
    return np.array(c, dtype=float) / 255.0


def save(name, albedo, normal, rough, metal):
    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray((np.clip(albedo, 0, 1) * 255).astype(np.uint8)).save(OUT / f"{name}_albedo.png")
    Image.fromarray(((normal * 0.5 + 0.5) * 255).astype(np.uint8)).save(OUT / f"{name}_normal.png")
    orm = np.dstack([np.ones_like(rough), np.clip(rough, 0, 1), np.clip(metal, 0, 1)])
    Image.fromarray((orm * 255).astype(np.uint8)).save(OUT / f"{name}_orm.png")
    print(f"  {name}: {albedo.shape[1]}x{albedo.shape[0]}")


def trapezoid_ribs(coord, period, flat=0.38, slope=0.12):
    """Trapezoidal sheet profile 0..1 along coord (pixels): a raised rib, sloped flanks, a flat pan."""
    t = (coord % period) / period
    up = smooth(0, slope, t) * (1 - smooth(flat + slope, flat + 2 * slope, t))
    return up


def corrugated(name, n, base, seed, ribs_vertical=True, soot=0.0, streak=0.12, rust=0.04):
    """Painted trapezoidal steel cladding; the tile is 2 m, 8 ribs (period n/8). A lap seam with screws on row 0."""
    period = n // 8
    rr, cc = np.mgrid[0:n, 0:n]
    along, across = (rr, cc) if ribs_vertical else (cc, rr)
    rib = trapezoid_ribs(across, period)
    # lap seam: a 6 px overlap band at the tile edge, screws in each pan
    seam = (along % n < 5).astype(float)
    pan_centre = ((across % period) / period - 0.78)
    screws = np.zeros((n, n))
    for k in range(8):
        cx = k * period + int(period * 0.78)
        d = np.hypot((across - cx + n // 2) % n - n // 2, (along - 10 + n // 2) % n - n // 2)
        screws = np.maximum(screws, 1 - smooth(2.0, 4.5, d))
    height = rib * 1.0 - seam * 0.25 + screws * 0.35 + (fbm(n, 64, seed + 1) - 0.5) * 0.04
    normal = normal_from_height(height * 6.0, 1.0)

    big = fbm(n, 300, seed + 2, 3)
    aniso = (0.12, 1.8) if ribs_vertical else (1.8, 0.12)
    streaks = fbm(n, 90, seed + 3, 3, aniso)
    valley = 1 - rib
    dirt = smooth(0.48, 0.75, streaks) * (0.45 + 0.55 * valley)
    rust_m = smooth(1 - rust * 6, 1.0, fbm(n, 18, seed + 4, 3)) * (0.3 + 0.7 * valley)
    col = srgb(base)[None, None, :] * (0.9 + 0.2 * big[..., None])
    col = col * (1 - streak * dirt[..., None]) * (1 - soot * smooth(0.3, 0.9, big)[..., None])
    col = col * (1 - 0.18 * rib[..., None] * 0) + 0.025 * rib[..., None]          # ribs catch a little more light
    col = col * (1 - 0.35 * seam[..., None])
    col = col * (1 - rust_m[..., None]) + srgb((105, 58, 30))[None, None, :] * rust_m[..., None]
    col = col * (1 - screws[..., None]) + srgb((150, 152, 150))[None, None, :] * screws[..., None]
    rough = 0.6 + 0.15 * dirt + 0.2 * rust_m - 0.25 * screws
    metal = 0.7 * screws
    save(name, col, normal, rough, metal)


def steel(name, n, base, seed):
    """Painted structural steel: mottled paint, small chips to bare metal, orange peel. Tile = 1 m."""
    mott = fbm(n, 120, seed, 4)
    chips = smooth(0.80, 0.86, fbm(n, 10, seed + 1, 3))
    peel = (fbm(n, 6, seed + 2, 2) - 0.5)
    col = srgb(base)[None, None, :] * (0.88 + 0.24 * mott[..., None])
    col = col * (1 - chips[..., None]) + srgb((120, 122, 124))[None, None, :] * chips[..., None]
    normal = normal_from_height(peel * 1.2 - chips * 0.6, 1.0)
    rough = 0.55 + 0.15 * mott - 0.2 * chips
    save(name, col, normal, rough, 0.95 * chips)


def concrete(name, n, base, seed):
    """Cast concrete: blotches, pores, a darker splash band low down is left to vertex colour. Tile = 2 m."""
    blot = fbm(n, 220, seed, 4)
    grain = fbm(n, 4, seed + 1, 2)
    pores = smooth(0.82, 0.9, pnoise(n, 2.5, seed + 2))
    stains = smooth(0.55, 0.8, fbm(n, 60, seed + 3, 3, (0.3, 1.5)))
    col = srgb(base)[None, None, :] * (0.82 + 0.3 * blot[..., None] + 0.08 * grain[..., None])
    col = col * (1 - 0.25 * stains[..., None]) * (1 - 0.5 * pores[..., None])
    normal = normal_from_height(grain * 1.5 - pores * 2.0 + blot * 0.6, 1.0)
    rough = 0.88 + 0.08 * grain - 0.1 * stains
    save(name, col, normal, rough, np.zeros((n, n)))


def cast_concrete(name, n, base, seed, streaks=0.22):
    """Cast-in-place concrete: formwork panel joints on the tile edges (tile = 2.4 m), tie holes on a 0.6 m grid,
    vertical rain streaks and efflorescence, blotchy cement tone."""
    rr, cc = np.mgrid[0:n, 0:n]
    blot = fbm(n, 260, seed, 4)
    grain = fbm(n, 4, seed + 1, 2)
    pores = smooth(0.84, 0.92, pnoise(n, 2.2, seed + 2))
    joint = np.maximum(1 - smooth(0, 3, np.minimum(rr % n, n - rr % n)), 1 - smooth(0, 3, np.minimum(cc % n, n - cc % n)))
    step = n // 4
    hole = np.zeros((n, n))
    for i in range(4):
        for j in range(4):
            cy, cx = i * step + step // 2, j * step + step // 2
            d = np.hypot(rr - cy, cc - cx)
            hole = np.maximum(hole, 1 - smooth(3.0, 6.0, d))
    streak = smooth(0.5, 0.85, fbm(n, 70, seed + 3, 4, (0.08, 2.4)))
    efflo = smooth(0.62, 0.9, fbm(n, 40, seed + 4, 3, (0.15, 1.6)))
    col = srgb(base)[None, None, :] * (0.84 + 0.26 * blot[..., None] + 0.06 * grain[..., None])
    col = col * (1 - streaks * streak[..., None]) * (1 - 0.45 * pores[..., None])
    col = col + 0.06 * efflo[..., None]
    col = col * (1 - 0.35 * joint[..., None]) * (1 - 0.55 * hole[..., None])
    normal = normal_from_height(grain * 1.2 - pores * 1.8 - joint * 2.5 - hole * 3.0 + blot * 0.5, 1.0)
    rough = 0.86 + 0.08 * grain - 0.12 * streak
    save(name, col, normal, rough, np.zeros((n, n)))


def voronoi_edges(n, cells, seed):
    """Periodic Voronoi F2 - F1 distance (small on cell edges = cracks), in pixels."""
    rng = np.random.default_rng(seed)
    pts = rng.uniform(0, n, (cells, 2))
    rr, cc = np.mgrid[0:n, 0:n].astype(np.float32)
    f1 = np.full((n, n), 1e9, np.float32)
    f2 = np.full((n, n), 1e9, np.float32)
    for py, px in pts:
        dy = np.abs(rr - py); dy = np.minimum(dy, n - dy)
        dx = np.abs(cc - px); dx = np.minimum(dx, n - dx)
        d = np.sqrt(dx * dx + dy * dy)
        f2 = np.where(d < f1, f1, np.minimum(f2, d))
        f1 = np.minimum(f1, d)
    return f2 - f1


def rock(name, n, base, seed):
    """Weathered granite/limestone: cracked blocks, strata, darker crevices, lichen. Tile = 5 m."""
    rr = np.mgrid[0:n, 0:n][0]
    edges = voronoi_edges(n, 9, seed)
    fine_edges = voronoi_edges(n, 34, seed + 1)
    breakup = smooth(0.35, 0.65, fbm(n, 60, seed + 6, 3))            # fissures fade in and out, not a tile grid
    crack = ((1 - smooth(0, 4, edges)) + 0.35 * (1 - smooth(0, 2, fine_edges))) * breakup
    warp = fbm(n, 120, seed + 2, 3)
    strata = 0.5 + 0.5 * np.sin((rr / n * 9 + warp * 3.0) * 2 * np.pi)
    mott = fbm(n, 90, seed + 3, 5)
    grain = fbm(n, 3, seed + 4, 2)
    lichen = smooth(0.62, 0.78, fbm(n, 30, seed + 5, 4))
    col = srgb(base)[None, None, :] * (0.7 + 0.5 * mott[..., None] + 0.14 * strata[..., None] + 0.08 * grain[..., None])
    col = col * (1 - 0.35 * np.clip(crack, 0, 1)[..., None])
    col = col * (1 - lichen[..., None] * 0.6) + srgb((118, 122, 84))[None, None, :] * lichen[..., None] * 0.6
    height = mott * 2.0 + strata * 0.6 + grain * 0.6 - np.clip(crack, 0, 1) * 2.4
    normal = normal_from_height(height, 1.6)
    rough = 0.86 + 0.08 * grain - 0.05 * lichen
    save(name, col, normal, rough, np.zeros((n, n)))


def moss(name, n, seed):
    """Alpine turf on ledges: dark olive grass with dry patches and exposed soil. Tile = 3 m."""
    blades = fbm(n, 2.0, seed, 2, (0.4, 1.6))
    patch = fbm(n, 70, seed + 1, 4)
    soil = smooth(0.66, 0.8, fbm(n, 25, seed + 2, 3))
    col = srgb((66, 74, 38))[None, None, :] * (0.75 + 0.4 * blades[..., None])
    col = col * (1 - smooth(0.45, 0.7, patch)[..., None]) + srgb((112, 102, 62)) * smooth(0.45, 0.7, patch)[..., None]
    col = col * (1 - soil[..., None]) + srgb((70, 60, 48)) * soil[..., None]
    normal = normal_from_height(blades * 1.4 - soil * 0.6, 1.0)
    rough = 0.93 - 0.05 * blades
    save(name, col, normal, rough, np.zeros((n, n)))


def hazard(name, n, seed):
    """Worn yellow/black 45-degree stripes; period n/4 so the diagonal tiles. Tile = 1 m."""
    rr, cc = np.mgrid[0:n, 0:n]
    period = n // 4
    stripe = (((rr + cc) % period) < period / 2).astype(float)
    wear = smooth(0.74, 0.8, fbm(n, 12, seed, 3))
    dirt = fbm(n, 80, seed + 1, 3)
    col = srgb((228, 172, 30)) * stripe[..., None] + srgb((24, 24, 24)) * (1 - stripe[..., None])
    col = col * (0.85 + 0.2 * dirt[..., None])
    col = col * (1 - wear[..., None]) + srgb((96, 98, 100))[None, None, :] * wear[..., None]
    normal = normal_from_height(-wear * 0.8 + (fbm(n, 5, seed + 2, 2) - 0.5) * 0.6, 1.0)
    rough = 0.55 + 0.2 * dirt - 0.15 * wear
    save(name, col, normal, rough, 0.8 * wear)


if __name__ == "__main__":
    print(f"Writing to {OUT}")
    corrugated("wall", 1024, (74, 88, 98), 11, ribs_vertical=True)
    corrugated("roof", 1024, (52, 58, 64), 23, ribs_vertical=True, soot=0.35, streak=0.2)
    corrugated("door", 1024, (58, 70, 80), 37, ribs_vertical=False, streak=0.16, rust=0.05)
    steel("steel", 512, (60, 64, 68), 41)
    concrete("concrete", 1024, (122, 120, 114), 53)
    hazard("hazard", 512, 61)
    cast_concrete("castconc", 1024, (150, 147, 140), 71)
    cast_concrete("castconc_dark", 1024, (112, 110, 105), 83, streaks=0.3)
    rock("rock", 1024, (100, 97, 91), 91)
    moss("moss", 1024, 97)
