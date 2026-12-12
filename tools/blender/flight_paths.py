"""Scene 1 flight paths, checked against the terrain, plus pines along the corridor the camera sees.

Plain Python (numpy only): python flight_paths.py --out build/env
Writes flight.json (control points for the three shots, three.js coordinates) and trees_far.json
([x, y, z, yaw, scale] pines within reach of the valley shots, heights taken from the baked terrain mesh's own
vertices so they sit on what is drawn, not on the analytic surface between them).
"""

import argparse
import json
from pathlib import Path

import numpy as np

import terrain_fn as tf

ap = argparse.ArgumentParser()
ap.add_argument("--out", default="build/env")
ap.add_argument("--grid", type=int, default=300)      # environment_build.py's terrain grid
ap.add_argument("--max-trees", type=int, default=9000)
args = ap.parse_args()
OUT = Path(args.out)

# ---- the terrain mesh as drawn (environment_build.py: sinh-spaced grid) -------------------------------------------
N, A, EXT, CX, CZ = args.grid, 5.5, 20000.0, 0.0, 150.0
s = np.sinh(A * np.linspace(-1, 1, N)) / np.sinh(A)
XS, ZS = CX + EXT * s, CZ + EXT * s
GH = tf.height(*np.meshgrid(XS, ZS))                  # rows = z, cols = x


def mesh_height(x, z):
    """Height of the drawn triangle under (x, z): quads split along (i,j)-(i+1,j+1)."""
    x = np.asarray(x, float)
    z = np.asarray(z, float)
    j = np.clip(np.searchsorted(XS, x) - 1, 0, N - 2)
    i = np.clip(np.searchsorted(ZS, z) - 1, 0, N - 2)
    u = (x - XS[j]) / (XS[j + 1] - XS[j])
    v = (z - ZS[i]) / (ZS[i + 1] - ZS[i])
    h00, h10, h11, h01 = GH[i, j], GH[i + 1, j], GH[i + 1, j + 1], GH[i, j + 1]   # (z, x) corners
    lower = v >= u            # triangle (00, 10, 11) holds points with v >= u
    return np.where(lower, h00 + v * (h10 - h00) + u * (h11 - h10), h00 + u * (h01 - h00) + v * (h11 - h01))


def clearance(pts, radius=40.0):
    """Highest ground within `radius` of each point (both the analytic and the drawn surface)."""
    out = []
    for x, _, z in pts:
        a = np.linspace(0, 2 * np.pi, 12, endpoint=False)
        xs = np.concatenate([[x], x + radius * np.cos(a)])
        zs = np.concatenate([[z], z + radius * np.sin(a)])
        out.append(max(tf.height(xs, zs).max(), mesh_height(xs, zs).max()))
    return np.array(out)


def valley_edge_right(z):
    c = 160 * np.sin(np.clip(z - 800, 0, None) / 2200)
    half = 400 + 0.16 * np.clip(z - 120, 0, None)
    return c + half


# ---- shot A: parallel tracking down the valley, hugging the right (forested) wall, S-curving ----------------------
zA = np.linspace(1980, 880, 23)
phase = (1980 - zA) / 1100 * 2 * np.pi * 0.85
xA = valley_edge_right(zA) - 150 + 42 * np.sin(phase)
pA = np.stack([xA, np.zeros_like(xA), zA], 1)
pA[:, 1] = clearance(pA) + 34 + 6 * np.sin(phase * 1.3)
# ---- shot B: head-on approach with a barrel roll past a camera on the valley floor ---------------------------------
zB = np.linspace(1620, 760, 12)
xB = -40 - 25 * np.sin((1620 - zB) / 860 * np.pi)
pB = np.stack([xB, np.zeros_like(xB), zB], 1)
pB[:, 1] = clearance(pB) + 58 - (1620 - zB) * 0.012
camB = np.array([-128.0, 0.0, 1000.0])
camB[1] = float(mesh_height([camB[0]], [camB[2]])[0]) + 7.0
# ---- shot C: low pass down the runway, pull-up over the hangar hill into the sun ------------------------------------
pC = np.array([
    [0, 26, 1080], [0, 24, 860], [0, 22, 640], [0, 22, 470], [0, 25, 330], [0, 40, 200],
    [0, 82, 80], [-4, 148, -30], [-30, 225, -140], [-95, 300, -240], [-190, 370, -330], [-300, 430, -420],
    [-430, 480, -520], [-570, 520, -620],
], float)                                    # the climb-out turns left into the low sun
camC = np.array([36.0, 1.5, 430.0])

for name, p, need in (("A", pA, 25), ("B", pB, 40), ("C", pC, 18)):
    g = clearance(p, 30)
    agl = p[:, 1] - g
    print(f"shot {name}: {len(p)} pts, length {np.linalg.norm(np.diff(p, axis=0), axis=1).sum():.0f} m, "
          f"min AGL {agl.min():.1f} m at z {p[agl.argmin(), 2]:.0f}")
    assert agl.min() > need * 0.6, f"shot {name} too low"

# camera A rides 30 m to the jet's left: check that line too
offA = pA.copy()
offA[:, 0] -= 30
print(f"camera A min AGL {(offA[:, 1] - clearance(offA, 15)).min():.1f} m")

flight = {
    "A": [[round(float(v), 1) for v in q] for q in pA],
    "B": [[round(float(v), 1) for v in q] for q in pB],
    "C": [[round(float(v), 1) for v in q] for q in pC],
    "camB": [round(float(v), 2) for v in camB],
    "camC": [round(float(v), 2) for v in camC],
}
(OUT / "flight.json").write_text(json.dumps(flight))

# ---- corridor pines: what the valley shots look at ----------------------------------------------------------------
rng = np.random.default_rng(17)
near = json.loads((OUT / "trees.json").read_text())
near_xz = np.array([[p[0], p[2]] for p in near])
pts = []
spacing = 12.0
x0, x1, z0, z1 = -700, 1500, 700, 2400
gx, gz = np.meshgrid(np.arange(x0, x1, spacing), np.arange(z0, z1, spacing))
gx = (gx + rng.uniform(-0.45, 0.45, gx.shape) * spacing).ravel()
gz = (gz + rng.uniform(-0.45, 0.45, gz.shape) * spacing).ravel()
path = np.concatenate([pA, pB])[:, [0, 2]]
d = np.min(np.hypot(gx[:, None] - path[None, :, 0], gz[:, None] - path[None, :, 1]), axis=1)
keep = d < 700
gx, gz, d = gx[keep], gz[keep], d[keep]
hh = tf.height(gx, gz)
e = 2.0
sx_ = (tf.height(gx + e, gz) - tf.height(gx - e, gz)) / (2 * e)
sz_ = (tf.height(gx, gz + e) - tf.height(gx, gz - e)) / (2 * e)
ny = 1 / np.sqrt(1 + sx_ ** 2 + sz_ ** 2)
fm = tf.forest_mask(gx, gz, hh, 1 - ny)
acc = rng.uniform(0, 1, gx.shape) < fm * 0.9
gx, gz, d = gx[acc], gz[acc], d[acc]
# not where the near set already stands
if len(near_xz):
    from math import inf
    cell = {}
    for x_, z_ in near_xz:
        cell.setdefault((int(x_ // 20), int(z_ // 20)), []).append((x_, z_))
    ok = np.ones(len(gx), bool)
    for k, (x_, z_) in enumerate(zip(gx, gz)):
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for (a, b) in cell.get((int(x_ // 20) + dx, int(z_ // 20) + dz), ()):
                    if (a - x_) ** 2 + (b - z_) ** 2 < 100:
                        ok[k] = False
    gx, gz, d = gx[ok], gz[ok], d[ok]
# keep a clearing around the shot B camera so no trunk fills its telephoto frame
clear = np.hypot(gx - camB[0], gz - camB[2]) > 120
gx, gz, d = gx[clear], gz[clear], d[clear]
order = np.argsort(d)[: args.max_trees]
gx, gz = gx[order], gz[order]
gy = mesh_height(gx, gz) - 0.8
for x_, y_, z_ in zip(gx, gy, gz):
    pts.append([round(float(x_), 2), round(float(y_), 2), round(float(z_), 2),
                round(float(rng.uniform(0, 2 * np.pi)), 2), round(float(rng.uniform(0.7, 1.4)), 2)])
# ---- shot D: a camera on the ground inside a stand of birches; the jet goes over low and the crowns whip --------
cand = []
for cx_ in np.arange(-300, 700, 25.0):
    for cz_ in np.arange(950, 1700, 25.0):
        e = 3.0
        sl = np.hypot(tf.height(cx_ + e, cz_) - tf.height(cx_ - e, cz_), tf.height(cx_, cz_ + e) - tf.height(cx_, cz_ - e)) / (2 * e)
        if sl > 0.08:
            continue
        near_n = sum(1 for q in pts if (q[0] - cx_) ** 2 + (q[2] - cz_) ** 2 < 45 ** 2)
        cand.append((near_n, cx_, cz_))
cand.sort(reverse=True)
_, dx_, dz_ = cand[0]
gD = float(mesh_height([dx_], [dz_])[0])
camD = [round(dx_, 2), round(gD + 1.7, 2), round(dz_, 2)]
# clear a little room round the camera, then ring it with hero birches (so the frame is full of trunks and crowns)
pts = [q for q in pts if (q[0] - dx_) ** 2 + (q[2] - dz_) ** 2 > 7 ** 2]
rngD = np.random.default_rng(99)
hero = 0
for k in range(46):
    rr_ = rngD.uniform(8, 42) ** 0.9 + 2
    an_ = rngD.uniform(0, 2 * np.pi)
    if abs(np.cos(an_)) > 0.92 and rr_ < 18:        # keep the sky line straight up the jet's track open
        continue
    hx, hz = dx_ + rr_ * np.cos(an_), dz_ + rr_ * np.sin(an_)
    pts.append([round(float(hx), 2), round(float(mesh_height([hx], [hz])[0]) - 0.5, 2), round(float(hz), 2),
                round(float(rngD.uniform(0, 6.28)), 2), round(float(rngD.uniform(0.85, 1.3)), 2)])
    hero += 1
pathD = np.array([[dx_ + 10, 0, dz_ + 560], [dx_ + 10, 0, dz_ + 200], [dx_ + 10, 0, dz_ - 200], [dx_ + 10, 0, dz_ - 700]], float)
pathD[:, 1] = clearance(pathD, 60) + 34
print(f"shot D camera {camD} (stand of {cand[0][0]} trees), {hero} hero birches, pass height {pathD[1, 1] - gD:.0f} m")
flight["D"] = [[round(float(v), 1) for v in q] for q in pathD]
flight["camD"] = camD
(OUT / "flight.json").write_text(json.dumps(flight))
(OUT / "trees_far.json").write_text(json.dumps(pts))
# and the same clearing in the near set (written back in place; filtering is idempotent)
near_kept = [p for p in near if np.hypot(p[0] - camB[0], p[2] - camB[2]) > 120]
if len(near_kept) != len(near):
    (OUT / "trees.json").write_text(json.dumps(near_kept))
print(f"near pines {len(near)} -> {len(near_kept)} after the camera B clearing")
print(f"RESULT flight.json written, corridor pines {len(pts)}")
