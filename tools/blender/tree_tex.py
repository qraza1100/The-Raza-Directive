"""Birch textures (plain Python: numpy + Pillow): python tree_tex.py --out build/env/tree_tex
Writes birch_bark.png (tileable white bark with lenticels and scars) and birch_leaves.png (4x4 RGBA atlas of
autumn birch twigs, hard alpha cut). tree_build.py (Blender) builds the trees with them."""
import argparse
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ap = argparse.ArgumentParser()
ap.add_argument("--out", required=True)
args = ap.parse_args()
TEX = Path(args.out)
TEX.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(5)


# ---------------------------------------------------------------------------------------------------
def bark_texture(path, w=512, h=1024):
    """White birch bark: chalky base, horizontal black lenticel dashes, dark scars, faint vertical striation."""
    yy, xx = np.mgrid[0:h, 0:w]
    base = 0.82 + 0.05 * np.sin(xx / w * 2 * np.pi * 3 + rng.uniform(0, 6)) + rng.normal(0, 0.025, (h, w))
    img = np.stack([base * 0.97, base * 0.96, base * 0.93], -1)
    im = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    for _ in range(420):                       # lenticels: thin horizontal dashes, wrapped across the seam
        x, y = rng.uniform(0, w), rng.uniform(0, h)
        L, t = rng.uniform(10, 70), rng.uniform(1.5, 4.5)
        g = int(rng.uniform(20, 60))
        for ox in (0, -w, w):
            d.ellipse([x + ox, y, x + ox + L, y + t], fill=(g, g, g + 4))
    for _ in range(26):                        # black scars around old branch stubs: chevrons and blotches
        x, y = rng.uniform(0, w), rng.uniform(0, h)
        s = rng.uniform(18, 60)
        g = int(rng.uniform(15, 40))
        for ox in (0, -w, w):
            d.polygon([(x + ox - s, y - s * 0.3), (x + ox, y + s * 0.15), (x + ox + s, y - s * 0.3),
                       (x + ox + s * 0.8, y), (x + ox, y + s * 0.45), (x + ox - s * 0.8, y)], fill=(g, g, g))
    im = im.filter(ImageFilter.GaussianBlur(0.6))
    im.save(path)


def leaf_atlas(path, n=1024, tiles=4):
    """4x4 atlas of autumn birch twigs: a thin twig with alternate ovate leaves, yellow to orange to rust, alpha cut."""
    S = 2                                      # supersample, then downsample for soft edges
    big = Image.new("RGBA", (n * S, n * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    T = n * S // tiles
    palette = [(242, 190, 40), (236, 156, 30), (226, 120, 24), (210, 92, 22), (246, 206, 70), (190, 70, 20)]
    for ty in range(tiles):
        for tx in range(tiles):
            ox, oy = tx * T, ty * T
            rr = np.random.default_rng(100 + ty * tiles + tx)
            # twig from the bottom centre toward the top, slightly curved
            pts = [(ox + T * 0.5 + rr.uniform(-0.05, 0.05) * T, oy + T * 0.97)]
            for k in range(1, 7):
                f = k / 6
                pts.append((ox + T * (0.5 + 0.12 * math.sin(f * 3 + rr.uniform(0, 3))), oy + T * (0.97 - 0.9 * f)))
            d.line(pts, fill=(70, 48, 36, 255), width=int(T * 0.012) + 1)
            nleaf = int(rr.integers(9, 15))
            base_col = palette[int(rr.integers(0, len(palette)))]
            for k in range(nleaf):
                f = 0.15 + 0.85 * (k / nleaf)
                px = ox + T * (0.5 + 0.12 * math.sin(f * 3)) + rr.uniform(-0.03, 0.03) * T
                py = oy + T * (0.97 - 0.9 * f)
                side = 1 if k % 2 else -1
                ang = math.radians(rr.uniform(25, 70)) * side - math.pi / 2
                L = T * rr.uniform(0.13, 0.2)
                Wd = L * rr.uniform(0.55, 0.7)
                # ovate leaf with a pointed tip (birch), as a polygon around its midrib
                outline = []
                for i in range(24):
                    s = i / 23
                    wdt = Wd * 0.5 * math.sin(math.pi * s) ** 0.8 * (1 - 0.35 * s)
                    outline.append((s * L, wdt))
                outline += [(s, -w_) for (s, w_) in reversed(outline)]
                ca, sa = math.cos(ang), math.sin(ang)
                poly = [(px + x * ca - y * sa, py + x * sa + y * ca) for x, y in outline]
                c = np.array(base_col) * rr.uniform(0.82, 1.1) + rr.normal(0, 10, 3)
                if rr.uniform() < 0.25:
                    c = np.array(palette[int(rr.integers(0, len(palette)))])
                col = tuple(int(v) for v in np.clip(c, 0, 255)) + (255,)
                d.polygon(poly, fill=col)
                tip = (px + L * ca, py + L * sa)
                d.line([(px, py), tip], fill=tuple(int(v * 0.75) for v in col[:3]) + (255,), width=max(1, int(T * 0.004)))
    im = big.resize((n, n), Image.LANCZOS)
    a = np.array(im)
    a[..., 3] = np.where(a[..., 3] > 110, 255, 0)      # hard cut for alpha testing, no fringes
    Image.fromarray(a).save(path)


bark_texture(TEX / "birch_bark.png")
leaf_atlas(TEX / "birch_leaves.png")
print("TREE textures written")
