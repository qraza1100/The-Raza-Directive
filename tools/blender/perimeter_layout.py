"""The perimeter's layout: fence posts every 3 m round the airfield with their ground heights, the gate, the towers.

    python perimeter_layout.py      (writes src/.../assets/env/perimeter.json; heights from terrain_fn.height)
"""
import json
from pathlib import Path
import numpy as np
import terrain_fn as tf

X, Z0, Z1 = 306.0, 16.0, 836.0                      # just outside the flat airfield (x +-300, z up to 780)
PATH = [(-X, Z0), (-X, Z1), (X, Z1), (X, Z0)]
GATE = (-X, 66.0, 80.0)                             # west side, where the road comes in (z 62..84)
STEP = 3.0

runs, run = [], []
for (ax, az), (bx, bz) in zip(PATH[:-1], PATH[1:]):
    L = float(np.hypot(bx - ax, bz - az)); n = int(round(L / STEP))
    for k in range(n + (1 if (bx, bz) == PATH[-1] else 0)):
        t = k / n
        x, z = ax + (bx - ax) * t, az + (bz - az) * t
        if abs(x - GATE[0]) < 0.1 and GATE[1] < z < GATE[2]:
            if run: runs.append(run); run = []
            continue
        run.append([round(x, 2), round(z, 2)])
runs.append(run)
for r in runs:
    xs = np.array([p[0] for p in r]); zs = np.array([p[1] for p in r])
    hs = tf.height(xs, zs)
    for p, h in zip(r, hs):
        p.append(round(float(h), 2))
H = lambda x, z: round(float(tf.height(np.array([x]), np.array([z]))[0]), 2)
towers = [[x, z, H(x, z)] for (x, z) in ((-X + 4, Z1 - 4), (X - 4, Z1 - 4), (-X + 4, 430.0), (X - 4, 430.0), (-X + 4, 40.0), (X - 4, 40.0))]
out = dict(runs=runs, gate=dict(x=GATE[0], z0=GATE[1], z1=GATE[2]), towers=towers,
           booth=[-X + 9, 90.0, 0.0], sign=[-X - 6, 60.0, H(-X - 6, 60.0)])
p = Path(__file__).resolve().parents[2] / "src/CinematicPortfolio.Web/wwwroot/assets/env/perimeter.json"
p.write_text(json.dumps(out, separators=(",", ":")))
print("RESULT", p.name, "posts", sum(len(r) for r in runs), "runs", len(runs), "kb", p.stat().st_size // 1024)
