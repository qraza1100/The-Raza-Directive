"""The airfield's ground layout as one unique texture (numpy + Pillow): runway, taxiways, aprons, grass, markings.

    python airfield_tex.py [out_dir] [size]

Covers three.js x in [-300, 300], z in [10, 780] (image top = z 780). Writes airfield_albedo.png (sRGB) and
airfield_orm.png (G = roughness: paint 0.55, concrete 0.85, grass 0.95, puddles 0.08). The layout constants are
also imported by airbase_build.py so structures sit on their pads.
"""

import sys
from pathlib import Path

import numpy as np


X0, X1, Z0, Z1 = -300.0, 300.0, 10.0, 780.0
RWY = dict(x=22.5, z0=60.0, z1=780.0)
APRON = (-130.0, 130.0, 10.0, 175.0)
TWY_R = (78.0, 100.0, 150.0, 700.0)
TWY_L = (-100.0, -78.0, 150.0, 560.0)
CONNECT = [(27.5, 78.0, 300.0, 322.0), (27.5, 78.0, 560.0, 582.0), (-78.0, -27.5, 420.0, 442.0)]
HAS = [(-150.0, 160.0, 90.0), (-150.0, 310.0, 90.0), (150.0, 420.0, -90.0)]    # x, z, yaw (opening faces +x / -x)
HAS_PADS = [(-138.0, -100.0, 138.0, 182.0), (-138.0, -100.0, 288.0, 332.0), (100.0, 138.0, 398.0, 442.0)]
OPS = (128.0, 260.0, 18.0, 150.0)                 # tower / operations hardstand
ROAD = (-270.0, -130.0, 62.0, 84.0)
PUDDLES = [(-6.0, 140.0, 9, 4), (8.0, 230.0, 6, 3), (-12.0, 330.0, 7, 3), (40.0, 100.0, 8, 4), (-60.0, 60.0, 6, 3),
           (95.0, 260.0, 5, 3), (-9.0, 520.0, 6, 2.5), (14.0, 40.0, 10, 4), (-24.0, 28.0, 7, 3), (3.0, 75.0, 5, 2.5),
           (-90.0, 175.0, 6, 3), (-112.0, 300.0, 5, 2.5), (88.0, 410.0, 6, 2.5), (120.0, 60.0, 9, 4), (150.0, 120.0, 6, 3),
           (-4.0, 610.0, 7, 2.5), (11.0, 690.0, 5, 2), (60.0, 30.0, 6, 3), (-75.0, 120.0, 5, 2)]
WET = (-60.0, 60.0, 10.0, 70.0)          # damp apron in front of the hangar: darker, semi-glossy (Metro wet look)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def build(out, size=4096):
    from PIL import Image, ImageDraw, ImageFont   # lazy: Blender imports this module for its layout constants
    W = H = size
    cols = np.arange(W)
    rows = np.arange(H)
    x = X0 + (cols + 0.5) * (X1 - X0) / W                       # per column
    z = Z1 - (rows + 0.5) * (Z1 - Z0) / H                       # per row (top = far end)
    XX, ZZ = np.meshgrid(x.astype(np.float32), z.astype(np.float32))
    px = (X1 - X0) / W                                          # metres per pixel (x)
    rng = np.random.default_rng(5)

    def rect(x0, x1, z0, z1, soft=None):
        s = soft or px
        dx = np.minimum(XX - x0, x1 - XX)
        dz = np.minimum(ZZ - z0, z1 - ZZ)
        return smooth(-s, s, np.minimum(dx, dz))

    def noise(scale, seed, octaves=4):
        acc = np.zeros((H, W), np.float32)
        amp = 1.0
        for o in range(octaves):
            n = max(2, int(size / scale * 2 ** o / 8))
            g = np.random.default_rng(seed + o).standard_normal((n + 1, n + 1)).astype(np.float32)
            gi = np.linspace(0, n, H, dtype=np.float32)
            gj = np.linspace(0, n, W, dtype=np.float32)
            i0 = np.clip(gi.astype(int), 0, n - 1)
            j0 = np.clip(gj.astype(int), 0, n - 1)
            ti = (gi - i0)[:, None]
            tj = (gj - j0)[None, :]
            ti, tj = ti * ti * (3 - 2 * ti), tj * tj * (3 - 2 * tj)
            a = g[i0][:, j0] * (1 - tj) + g[i0][:, j0 + 1] * tj
            b = g[i0 + 1][:, j0] * (1 - tj) + g[i0 + 1][:, j0 + 1] * tj
            acc += (a * (1 - ti) + b * ti) * amp
            amp *= 0.5
        return acc / 1.9

    big = noise(60, 1)
    mid = noise(10, 11)
    fine = noise(1.5, 21, 2)
    # ---- surfaces -----------------------------------------------------------------------------------------------
    grass_c = np.array([0.105, 0.125, 0.05])
    dry_c = np.array([0.2, 0.18, 0.1])
    col = grass_c[None, None, :] * (0.85 + 0.25 * mid[..., None])
    col = col * (1 - smooth(0.1, 0.6, big)[..., None]) + dry_c * smooth(0.1, 0.6, big)[..., None] * (0.9 + 0.2 * fine[..., None])
    rough = np.full((H, W), 0.95, np.float32)

    asphalt = np.zeros((H, W), np.float32)
    concrete = np.zeros((H, W), np.float32)
    for r in (TWY_R, TWY_L):
        asphalt = np.maximum(asphalt, rect(r[0], r[1], r[2], r[3]))
    for c in CONNECT:
        asphalt = np.maximum(asphalt, rect(*c))
    asphalt = np.maximum(asphalt, rect(-27.5, 27.5, RWY["z0"], RWY["z1"]))       # runway shoulders
    asphalt = np.maximum(asphalt, rect(*ROAD))
    concrete = np.maximum(concrete, rect(-RWY["x"], RWY["x"], RWY["z0"], RWY["z1"]))
    concrete = np.maximum(concrete, rect(*APRON))
    for p in HAS_PADS:
        concrete = np.maximum(concrete, rect(*p))
    concrete = np.maximum(concrete, rect(*OPS))
    asphalt = asphalt * (1 - concrete)

    asph_c = np.array([0.085, 0.085, 0.082])
    a_col = asph_c[None, None, :] * (0.85 + 0.18 * mid[..., None] + 0.12 * fine[..., None])
    # concrete slabs 5 m: per-slab tone, dark joints
    sx = np.floor(XX / 5.0).astype(np.int32)
    sz = np.floor(ZZ / 5.0).astype(np.int32)
    slab_tone = (np.sin(sx * 12.9898 + sz * 78.233) * 43758.5453) % 1.0
    joint = np.maximum(1 - smooth(0, px * 1.2, np.abs(XX / 5.0 - np.round(XX / 5.0)) * 5.0),
                       1 - smooth(0, px * 1.2, np.abs(ZZ / 5.0 - np.round(ZZ / 5.0)) * 5.0))
    conc_c = np.array([0.3, 0.295, 0.28])
    c_col = conc_c[None, None, :] * (0.88 + 0.1 * slab_tone[..., None] + 0.08 * mid[..., None] + 0.05 * fine[..., None])
    c_col = c_col * (1 - 0.35 * joint[..., None])
    # rubber / tyre deposits near both runway ends, oil and wear streaks
    rubber = np.zeros((H, W), np.float32)
    for za, zb in ((80.0, 280.0), (560.0, 740.0)):
        streak = smooth(-0.2, 0.7, noise(5, 31, 3)) * rect(-10, 10, za, zb, soft=14.0)
        lanes = np.exp(-((np.abs(XX) - 3.0) ** 2) / 8.0)
        rubber = np.maximum(rubber, streak * (0.3 + 0.7 * lanes) * (0.8 + 0.2 * fine))
    oil = smooth(0.62, 0.8, noise(3, 41, 3)) * concrete * 0.5
    c_col = c_col * (1 - 0.55 * rubber[..., None]) * (1 - 0.3 * oil[..., None])
    col = col * (1 - asphalt[..., None]) + a_col * asphalt[..., None]
    col = col * (1 - concrete[..., None]) + c_col * concrete[..., None]
    rough = rough * (1 - asphalt) + 0.9 * asphalt
    rough = rough * (1 - concrete) + (0.84 + 0.05 * fine) * concrete

    # ---- markings ---------------------------------------------------------------------------------------------------
    white = np.zeros((H, W), np.float32)
    yellow = np.zeros((H, W), np.float32)
    rz0, rz1 = RWY["z0"], RWY["z1"]
    for sxn in (-1, 1):
        white = np.maximum(white, rect(sxn * 21.6 - 0.45, sxn * 21.6 + 0.45, rz0 + 2, rz1 - 2))
    zc = rz0 + 32.0
    while zc + 30 < rz1 - 32:
        white = np.maximum(white, rect(-0.45, 0.45, zc, zc + 30))
        zc += 50.0
    mid_z = (rz0 + rz1) / 2

    def both_ends(fn):
        for far in (True, False):
            fn(lambda z: z if far else (rz0 + rz1) - z)

    def keys(m):
        for sxn in (-1, 1):
            for k in range(8):
                xa = sxn * (3.0 + k * 2.3)
                zz = sorted((m(rz1 - 33), m(rz1 - 3)))
                white[:] = np.maximum(white, rect(min(xa, xa + sxn * 1.8), max(xa, xa + sxn * 1.8), zz[0], zz[1]))

    def tdz(m):
        for k, zz in enumerate((rz1 - 120, rz1 - 150, rz1 - 180)):
            for sxn in (-1, 1):
                z_ = sorted((m(zz - 15), m(zz)))
                white[:] = np.maximum(white, rect(min(sxn * 6, sxn * (12 - k)), max(sxn * 6, sxn * (12 - k)), z_[0], z_[1]))

    def aim(m):
        for sxn in (-1, 1):
            z_ = sorted((m(rz1 - 255), m(rz1 - 210)))
            white[:] = np.maximum(white, rect(min(sxn * 7, sxn * 17), max(sxn * 7, sxn * 17), z_[0], z_[1]))

    both_ends(keys)
    both_ends(tdz)
    both_ends(aim)
    # taxiway centrelines and edge lines (yellow), lead-in to the hangar, holding positions
    for r in (TWY_R, TWY_L):
        xc = (r[0] + r[1]) / 2
        yellow = np.maximum(yellow, rect(xc - 0.15, xc + 0.15, r[2], r[3]))
        for e in (r[0] + 0.6, r[1] - 0.6):
            yellow = np.maximum(yellow, rect(e - 0.08, e + 0.08, r[2], r[3]))
    for c in CONNECT:
        zc_ = (c[2] + c[3]) / 2
        yellow = np.maximum(yellow, rect(c[0], c[1], zc_ - 0.15, zc_ + 0.15))
        hx = c[0] + 8 if c[0] > 0 else c[1] - 8
        for k in range(4):
            off = (k - 1.5) * 0.45
            yellow = np.maximum(yellow, rect(hx + off - 0.08, hx + off + 0.08, c[2] + 1, c[3] - 1) *
                                (1.0 if k < 2 else (((ZZ - c[2]) // 1.0) % 2 == 0)))
    yellow = np.maximum(yellow, rect(-0.15, 0.15, 10, 175))
    for p in HAS_PADS:
        zc_ = (p[2] + p[3]) / 2
        yellow = np.maximum(yellow, rect(p[0], p[1], zc_ - 0.15, zc_ + 0.15))
        yellow = np.maximum(yellow, rect((p[0] + p[1]) / 2 - 0.15, (p[0] + p[1]) / 2 + 0.15, zc_ - 6, zc_ + 6))
    for xs_ in (-60, 60):                                       # apron stands: lead-in + stop bar
        yellow = np.maximum(yellow, rect(xs_ - 0.15, xs_ + 0.15, 40, 160))
        yellow = np.maximum(yellow, rect(xs_ - 4, xs_ + 4, 60, 60.5))
    white *= concrete + asphalt * 0
    paint_wear = smooth(0.45, 0.7, noise(1.0, 51, 3) * 0.5 + 0.5) * 0.35
    white *= 1 - paint_wear
    yellow *= 1 - paint_wear * 0.8
    col = col * (1 - white[..., None]) + np.array([0.80, 0.80, 0.78]) * white[..., None]
    col = col * (1 - yellow[..., None]) + np.array([0.78, 0.58, 0.12]) * yellow[..., None]
    rough = rough * (1 - np.maximum(white, yellow)) + 0.6 * np.maximum(white, yellow)

    # ---- runway designators (Pillow text, rotated to read from the approach) ----------------------------------------
    try:
        font = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", int(size * 0.0075 * 40 / 8))
    except OSError:
        font = ImageFont.load_default()
    for label, zc_, flip in (("25", rz1 - 60, False), ("07", rz0 + 60, True)):   # each reads from its approach
        tile = Image.new("L", (int(28 / px), int(28 / px)), 0)
        d = ImageDraw.Draw(tile)
        d.text((tile.width / 2, tile.height / 2), label, fill=255, font=font, anchor="mm")
        tile = tile.resize((tile.width, int(tile.height * (px / ((Z1 - Z0) / H)))))
        if not flip:
            tile = tile.rotate(180)
        arr = np.asarray(tile, np.float32) / 255.0
        r0 = int((Z1 - zc_) / ((Z1 - Z0) / H)) - arr.shape[0] // 2
        c0 = int((0 - X0) / px) - arr.shape[1] // 2
        m = arr * (1 - paint_wear[r0:r0 + arr.shape[0], c0:c0 + arr.shape[1]])
        sub = col[r0:r0 + arr.shape[0], c0:c0 + arr.shape[1]]
        col[r0:r0 + arr.shape[0], c0:c0 + arr.shape[1]] = sub * (1 - m[..., None]) + np.array([0.8, 0.8, 0.78]) * m[..., None]

    # ---- puddles: darker, glassy ------------------------------------------------------------------------------------
    for (pxc, pzc, a, b) in PUDDLES:
        e = ((XX - pxc) / a) ** 2 + ((ZZ - pzc) / b) ** 2 + 0.6 * mid
        p = 1 - smooth(0.7, 1.0, e)
        col = col * (1 - 0.35 * p[..., None])
        rough = rough * (1 - p) + 0.08 * p

    wet = rect(*WET, soft=12.0) * (0.55 + 0.45 * smooth(-0.3, 0.5, mid))
    col = col * (1 - 0.28 * wet[..., None])
    rough = rough * (1 - 0.6 * wet) + 0.3 * 0.6 * wet
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    lin = np.clip(col, 0, 1)
    srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)
    Image.fromarray((srgb * 255).astype(np.uint8)).save(out / "airfield_albedo.png")
    orm = np.dstack([np.ones_like(rough), np.clip(rough, 0, 1), np.zeros_like(rough)])
    Image.fromarray((orm * 255).astype(np.uint8)).resize((size // 2, size // 2), Image.BILINEAR).save(out / "airfield_orm.png")
    Image.fromarray((srgb * 255).astype(np.uint8)).resize((1024, 1024)).save(out / "airfield_preview.png")
    print(f"airfield texture {size}px, {px:.3f} m/px")


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent / "build" / "tex",
          int(sys.argv[2]) if len(sys.argv) > 2 else 4096)
