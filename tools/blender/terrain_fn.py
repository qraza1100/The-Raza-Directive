"""The airbase's terrain as a pure function (numpy only), shared by every build script.

Coordinates are three.js: x right, y up (metres), z toward the runway end. The hangar portal sits at the valley's
head (z ~ +6..16), the runway runs along +z from z = 16 to 620, and a side valley opens toward the sun (azimuth 225,
behind-left of a camera looking at the hangar) so the base is sunlit at golden hour, as in the reference.
"""

import numpy as np

SUN_AZIMUTH = 225.0        # degrees, three.js Spherical theta (x = sin, z = cos)
SUN_ELEVATION = 14.0      # Metro Exodus 'Taiga' golden hour (8-15 deg); keep atmosphere.js SUN in step
AIRFIELD = (-300.0, 300.0, -40.0, 780.0)     # flat area (x0, x1, z0, z1): exactly y = 0
PORTAL_HALF = 80.0                            # cliff is vertical-steep within |x| < this, behind z = CLIFF_Z
CLIFF_Z = 6.0


def sun_dir():
    """Unit vector toward the sun, three.js coordinates."""
    phi = np.radians(90 - SUN_ELEVATION)
    th = np.radians(SUN_AZIMUTH)
    return np.array([np.sin(phi) * np.sin(th), np.cos(phi), np.sin(phi) * np.cos(th)])


_PERM = {}


def _tables(seed):
    if seed not in _PERM:
        rng = np.random.default_rng(seed)
        p = rng.permutation(256)
        a = rng.uniform(0, 2 * np.pi, 256)
        _PERM[seed] = (np.concatenate([p, p]), np.cos(a), np.sin(a))
    return _PERM[seed]


def perlin(x, y, seed=0):
    p, gx, gy = _tables(seed)
    xi = np.floor(x).astype(np.int64)
    yi = np.floor(y).astype(np.int64)
    xf, yf = x - xi, y - yi
    xi &= 255
    yi &= 255
    fade = lambda t: t * t * t * (t * (t * 6 - 15) + 10)
    u, v = fade(xf), fade(yf)

    def g(ix, iy, dx, dy):
        h = p[p[ix] + iy]
        return gx[h] * dx + gy[h] * dy

    n00 = g(xi, yi, xf, yf)
    n10 = g(xi + 1, yi, xf - 1, yf)
    n01 = g(xi, yi + 1, xf, yf - 1)
    n11 = g(xi + 1, yi + 1, xf - 1, yf - 1)
    a = n00 + u * (n10 - n00)
    b = n01 + u * (n11 - n01)
    return (a + v * (b - a)) * 1.414


def fbm(x, y, octaves=5, seed=0, lac=2.0, gain=0.5):
    acc, amp, f, tot = 0.0, 1.0, 1.0, 0.0
    for i in range(octaves):
        acc = acc + perlin(x * f, y * f, seed + i) * amp
        tot += amp
        amp *= gain
        f *= lac
    return acc / tot


def ridged(x, y, octaves=8, seed=0, lac=2.05, gain=2.2, offset=1.0, H=0.92):
    """Musgrave ridged multifractal, ~0..1."""
    result, weight, f, norm = 0.0, 1.0, 1.0, 0.0
    for i in range(octaves):
        s = offset - np.abs(perlin(x * f, y * f, seed + i))
        s = s * s * weight
        weight = np.clip(s * gain, 0, 1)
        result = result + s * f ** (-H)
        norm += f ** (-H)
        f *= lac
    return result / norm


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def valley_distance(x, z):
    """Signed distance outside the open ground (positive = into the mountains), metres."""
    x = np.asarray(x, float)
    z = np.asarray(z, float)
    # main valley along +z, widening and gently meandering downstream
    xm = x - 160 * np.sin(np.clip(z - 800, 0, None) / 2200)
    half = 400 + 0.16 * np.clip(z - 120, 0, None)
    d_main = np.abs(xm) - half
    # the cliff at the valley head; straight behind the portal, ragged elsewhere
    rag = 30 * fbm(x / 160, np.full_like(x, 3.7), 3, seed=11) + 0.06 * np.clip(np.abs(x) - PORTAL_HALF, 0, None)
    zc = CLIFF_Z + np.where(np.abs(x) < PORTAL_HALF, 0.0, rag * smoothstep(PORTAL_HALF, PORTAL_HALF + 60, np.abs(x)))
    d_back = zc - z
    d = np.maximum(d_main, d_back)
    # side valley toward the sun (behind-left), floor rising gently
    s = sun_dir()
    ux, uz = s[0], s[2]
    n = np.hypot(ux, uz)
    ux, uz = ux / n, uz / n
    ox, oz = -400.0, -90.0          # branches off the main valley's left wall, clear of the hangar hill
    along = (x - ox) * ux + (z - oz) * uz
    across = np.abs(-(x - ox) * uz + (z - oz) * ux)
    side_half = 240 + 0.07 * np.clip(along, 0, None) + 40 * fbm(along / 400, np.full_like(along, 9.1), 2, seed=21)
    d_side = np.where(along > -40, across - side_half, 1e6)
    return np.minimum(d, d_side), along


def height(x, z):
    """Terrain height (metres) at three.js (x, z)."""
    x = np.asarray(x, float)
    z = np.asarray(z, float)
    d, along = valley_distance(x, z)
    dd = np.clip(d, 0, None)
    # big alpine massifs: domain-warped ridged noise, rising over ~3 km from the valley edges
    sx, sz = x / 4200.0, z / 4200.0
    wx = fbm(sx * 1.1, sz * 1.1, 3, seed=31)
    wz = fbm(sx * 1.1 + 5.2, sz * 1.1 + 1.3, 3, seed=37)
    r = ridged(sx + 0.35 * wx, sz + 0.35 * wz, 7, seed=41, gain=1.6, H=1.0)
    r = np.clip((r - 0.15) / 0.65, 0, 1.15)
    # the big snowy massifs start ~0.5 km back so their peaks show above the host hill (as in the reference)
    mass = 3000 * smoothstep(350, 3800, dd) ** 0.9 * (0.3 + 0.85 * r)
    # forested foothills: gradual rise off the valley floor
    foot = (70 + 55 * fbm(x / 500, z / 500, 3, seed=55)) * smoothstep(0, 300, dd)
    # sheer rock cliff at the valley head, around the hangar portal
    near_portal = (np.abs(x) < PORTAL_HALF + 60) & (z < 80) & (z > -500)
    cliff_h = 75 + 30 * fbm(x / 60, z / 60, 3, seed=51)
    fade = 1 - smoothstep(PORTAL_HALF, PORTAL_HALF + 60, np.abs(x))
    # sheer directly behind the portal (it hides that face); beside it the rock leans back over ~26 m so the
    # cliff mesh has rows to carve buttresses and gullies into (a heightmap can't detail a vertical wall)
    lean = 4.0 + 22.0 * smoothstep(46.0, 70.0, np.abs(x))
    cliff = np.where(near_portal, cliff_h * np.clip(dd / lean, 0, 1) ** 0.8 * fade, 0.0)
    # the rocky host hill the hangar is cut into: a rounded mass rising behind the portal
    host = (150 + 40 * fbm(x / 90, z / 90, 3, seed=57)) * np.exp(-((x / 190.0) ** 2 + ((z + 170.0) / 170.0) ** 2))
    host = host * smoothstep(0, 6.0, dd)
    rough = 22 * fbm(x / 120, z / 120, 5, seed=61) * smoothstep(0, 120, dd)
    mount = np.maximum(np.maximum(cliff, foot), host) + mass + rough
    inside = d <= 0
    # open ground: flat airfield, gentle meadow outside it, the side valley floor climbing toward the sun
    x0, x1, z0, z1 = AIRFIELD
    edge = np.maximum.reduce([x0 - x, x - x1, z0 - z, z - z1])
    meadow = (3 + 3 * fbm(x / 160, z / 160, 3, seed=71)) * smoothstep(0, 150, edge)
    side_floor = np.where(along > 0, 0.06 * along, 0.0) * smoothstep(0, 200, edge)
    ground = meadow + side_floor
    # blend ground into the foothills so valley edges are slopes, not walls
    h = np.where(inside, ground, ground + mount)
    # cap the cliff at the portal to the portal height (44 m), rising steeply behind (see post_build.py)
    near = (np.abs(x) < 52) & (z > -60) & (z < 12)
    behind = np.clip(-8.0 - z, 0, None)
    cap = 44.0 + 2.2 * np.clip(-6.0 - z, 0, None) + 14.0 * fbm(x / 22.0, z / 22.0, 4, seed=91) * smoothstep(0, 10, behind)
    return np.where(near, np.minimum(h, cap), h)


def forest_mask(x, z, h, slope):
    """0..1 where pines grow: low-mid slopes, off the airfield, broken into stands."""
    x0, x1, z0, z1 = AIRFIELD
    edge = np.maximum.reduce([x0 - 30 - x, x - x1 - 30, z0 - 30 - z, z - z1 - 30])
    stands = smoothstep(0.0, 0.25, fbm(x / 260, z / 260, 4, seed=81) + 0.05)
    alt = 1 - smoothstep(1100, 1500, h)
    steep = 1 - smoothstep(0.55, 0.8, slope)       # slope = 1 - normal.y
    return stands * alt * steep * smoothstep(0, 40, edge)


if __name__ == "__main__":
    # quick look: shaded relief of the central 8 km
    import sys
    from PIL import Image
    n = 700
    xs = np.linspace(-4000, 4000, n)
    zs = np.linspace(-4500, 3500, n)
    X, Z = np.meshgrid(xs, zs)
    Hh = height(X, Z)
    dx = (xs[1] - xs[0])
    gz, gx = np.gradient(Hh, dx)
    nrm = np.dstack([-gx, np.ones_like(Hh), -gz])
    nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    s = sun_dir()
    shade = np.clip((nrm * s).sum(2), 0, 1)
    col = np.dstack([shade] * 3) * 0.85 + 0.15
    col *= np.where(Hh[..., None] > 1600, [1, 1, 1.05], np.where(Hh[..., None] > 1, [0.8, 0.75, 0.65], [0.5, 0.65, 0.4]))
    img = (np.clip(col, 0, 1) * 255).astype(np.uint8)
    out = sys.argv[1] if len(sys.argv) > 1 else "relief.png"
    Image.fromarray(img).save(out)
    print("max height", Hh.max().round(), "at base", height(np.array([0.0]), np.array([200.0])),
          "behind portal", height(np.array([0.0, 90.0]), np.array([-30.0, -30.0])))
