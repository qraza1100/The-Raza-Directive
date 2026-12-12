"""Hangar 02: the mountain hangar of the reference airbase, in scene coordinates.

    blender --background --factory-startup --python-exit-code 1 --python hangar02_build.py -- [--out build/hangar-02.glb]

A cast-concrete portal (92 x 44 m, 20 m deep) is set into the cliff that terrain_fn.py raises at the valley head;
behind it a concrete hall 44 x 40 m (hangar.js / config.js contract: x +-22, z -30..10, eaves 19, ridge 23) keeps
the steel trusses, lamps and office, and adds catwalks with orange railings and rows of ceiling light strips.
Sliding doors DoorL / DoorR (centred x = -+11, z = 10) run into pockets inside the concrete piers.
"""

import argparse
import json
import math
import sys
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import bkit as K  # noqa: E402
from bkit import Group, V, beam, box, cyl, ibeam, prism_x, prism_z, text  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--tex", default=str(HERE / "build" / "tex"))
ap.add_argument("--out", default=str(HERE / "build" / "hangar-02.glb"))
ap.add_argument("--labels", default=str(HERE / "labels" / "labels.json"))
args = ap.parse_args(argv)
LABELS = json.loads(Path(args.labels).read_text(encoding="utf-8"))["hangar"]
K.setup(args.tex)

W, H, BACK, MOUTH, RIDGE = 44.0, 19.0, -30.0, 10.0, 23.0
DOOR_H = H - 0.5
LAMPS = [(-12, -8), (0, -8), (12, -8), (-8, 2), (8, 2)]
SPOTS = [(-13, -6), (0, -6), (13, -6)]
FRAMES_Z = [-26, -18, -10, -2]                 # z = 6 is now inside the portal lintel
PX, PH, PZ0, PZ1, PL0 = 46.0, 44.0, -4.0, 16.0, 2.0
OPEN = 22.25                                   # half width of the portal opening
X2 = W / 2


def roof_y(x):
    return RIDGE - (RIDGE - H) * abs(x) / X2


CC = K.tex_mat("conc_portal", "castconc", 2.4)
CCD = K.tex_mat("conc_hall", "castconc_dark", 2.4)
CONC = K.tex_mat("conc_plinth", "concrete", 2.0)
STEEL = K.tex_mat("hangar_steel", "steel", 1.0)
HAZ = K.tex_mat("hangar_hazard", "hazard", 1.0)
DOOR = K.tex_mat("hangar_door", "door", 2.0)
SIGN = K.flat_mat("hangar_sign", (214, 208, 192), 0.7)
RED = K.flat_mat("hangar_red", (150, 28, 22), 0.45)
YEL = K.flat_mat("hangar_pipe_yellow", (196, 150, 30), 0.5)
ORANGE = K.flat_mat("hangar_rail", (214, 92, 26), 0.5)
ENAMEL = K.flat_mat("hangar_enamel", (36, 42, 46), 0.4, 0.3)
LIGHT = K.flat_mat("hangar_lightstrip", (230, 225, 210), 0.3, 0, emit=(255, 236, 205), strength=2.2)
FLOOD = K.flat_mat("hangar_flood", (230, 225, 210), 0.2, 0, emit=(255, 226, 180), strength=4.0)
WINDOW = K.flat_mat("hangar_window", (40, 36, 30), 0.2, 0.0, emit=(255, 186, 120), strength=0.55)

S = Group("Hangar02")
ZC, ZD = (BACK + MOUTH) / 2, MOUTH - BACK

# ---- the hall ---------------------------------------------------------------------------------------------------------
for sx in (-1, 1):
    box(S, CONC, (sx * (X2 - 0.15), 0.3, ZC), (0.5, 0.6, ZD))
    box(S, CCD, (sx * X2, H / 2, ZC), (0.4, H, ZD))
box(S, CONC, (0, 0.3, BACK + 0.15), (W, 0.6, 0.5))
prism_z(S, CCD, [(-X2, 0), (X2, 0), (X2, H), (0, RIDGE), (-X2, H)], BACK - 0.2, BACK + 0.2)


def slab(g, mat, x0, x1, z0, z1, t):
    corners = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
    bot = [g.bm.verts.new(V(x, roof_y(x) - t / 2, z)) for x, z in corners]
    top = [g.bm.verts.new(V(x, roof_y(x) + t / 2, z)) for x, z in corners]
    g.bm.faces.new(bot)
    g.bm.faces.new(list(reversed(top)))
    for i in range(4):
        j = (i + 1) % 4
        g.bm.faces.new([bot[i], bot[j], top[j], top[i]])
    g.tag(bot + top, mat)


slab(S, CCD, -X2 - 0.2, 0, BACK - 0.2, PL0 + 0.5, 0.4)
slab(S, CCD, 0, X2 + 0.2, BACK - 0.2, PL0 + 0.5, 0.4)

TOP_OFF, BOT_Y = 0.575, 16.9
for z in FRAMES_Z:
    for sx in (-1, 1):
        x = sx * (X2 - 0.5)
        ibeam(S, STEEL, x, z, 0, roof_y(x) - TOP_OFF + 0.15)
        box(S, HAZ, (x, 0.75, z), (0.72, 1.5, 0.52))
        box(S, STEEL, (x, 0.025, z), (0.9, 0.05, 0.9))
    xs = [-(X2 - 0.5) + i * (W - 1.0) / 12 for i in range(13)]
    tops = [roof_y(x) - TOP_OFF for x in xs]
    beam(S, STEEL, (xs[0], tops[0], z), (0, roof_y(0) - TOP_OFF, z), 0.22, 0.3)
    beam(S, STEEL, (xs[-1], tops[-1], z), (0, roof_y(0) - TOP_OFF, z), 0.22, 0.3)
    beam(S, STEEL, (xs[0], BOT_Y, z), (xs[-1], BOT_Y, z), 0.22, 0.26)
    for i, x in enumerate(xs):
        beam(S, STEEL, (x, BOT_Y, z), (x, tops[i], z), 0.12, 0.12)
        if i < 12:
            if x < -0.01:
                beam(S, STEEL, (x, tops[i], z), (xs[i + 1], BOT_Y, z), 0.11, 0.11)
            else:
                beam(S, STEEL, (x, BOT_Y, z), (xs[i + 1], tops[i + 1], z), 0.11, 0.11)
for k in range(-5, 6):
    x = k * 4.0
    y = roof_y(x) - 0.2 - 0.15
    beam(S, STEEL, (x, y, BACK), (x, y, PL0), 0.12, 0.3)

# ceiling light strips (the warm lit interior of the reference)
for x in (-11.0, 0.0, 11.0):
    z = BACK + 2.5
    while z + 3.2 < PL0 - 0.5:
        box(S, ENAMEL, (x, 16.62, z + 1.6), (0.5, 0.1, 3.3))
        box(S, LIGHT, (x, 16.54, z + 1.6), (0.36, 0.06, 3.1))
        cyl(S, STEEL, (x, 16.65, z + 1.6), (x, BOT_Y, z + 1.6), 0.025, seg=6)
        z += 4.0

# catwalks with orange railings along both walls
for sx in (-1, 1):
    xin, xw = sx * (X2 - 0.2 - 1.3), sx * (X2 - 0.2)
    z0, z1 = BACK + 1.5, PL0 - 0.5
    box(S, STEEL, ((xin + xw) / 2, 6.45, (z0 + z1) / 2), (1.3, 0.08, z1 - z0))
    box(S, STEEL, (xin, 6.33, (z0 + z1) / 2), (0.06, 0.18, z1 - z0))
    z = z0
    while z <= z1 + 0.01:
        beam(S, ORANGE, (xin, 6.5, z), (xin, 7.6, z), 0.05, 0.05)
        z += 2.0
    for y, s in ((7.6, 0.07), (7.05, 0.05)):
        beam(S, ORANGE, (xin, y, z0), (xin, y, z1), s, s)
    z = z0 + 1.0
    while z < z1:
        beam(S, STEEL, (xw, 5.1, z), (xin, 6.4, z), 0.08, 0.08)
        z += 4.0
    # ladder at the front end
    for dz in (-0.25, 0.25):
        beam(S, YEL, (xw - sx * 0.35, 0.0, z1 + 0.6 + dz), (xw - sx * 0.35, 6.45, z1 + 0.6 + dz), 0.05, 0.05)
    for k in range(1, 21):
        beam(S, YEL, (xw - sx * 0.35, k * 0.31, z1 + 0.35), (xw - sx * 0.35, k * 0.31, z1 + 0.85), 0.03, 0.03)

# services
for sx in (-1, 1):
    box(S, STEEL, (sx * (X2 - 0.7), 9.5, ZC), (0.45, 0.12, ZD - 0.4))
cyl(S, RED, (-X2 + 0.3, 4.0, BACK + 0.5), (X2 - 0.3, 4.0, BACK + 0.5), 0.09)
cyl(S, YEL, (-X2 + 0.3, 4.45, BACK + 0.45), (X2 - 0.3, 4.45, BACK + 0.45), 0.06)
for sx, z in ((-1, -20), (-1, -4), (1, -12), (1, 0)):
    x = sx * (X2 - 0.35)
    box(S, ENAMEL, (x, 1.9, z), (0.3, 1.4, 1.0))
    box(S, HAZ, (x - sx * 0.16, 2.75, z), (0.02, 0.12, 1.0))
    cyl(S, STEEL, (x, 2.6, z + 0.3), (x, 9.45, z + 0.3), 0.04, seg=8)
for sx, z in ((-1, -18), (1, -10)):
    x = sx * (X2 - 0.5 - 0.42)
    box(S, RED, (x, 2.15, z), (0.25, 0.9, 0.55))
    box(S, RED, (x, 3.05, z), (0.04, 0.4, 0.75))
    text(S, SIGN, LABELS["extinguisher"], 0.3, (x - sx * 0.035, 3.05, z), K.R_RIGHT if sx > 0 else K.R_LEFT, 0.01)

# office block, back-left
OX0, OX1, OZ0, OZ1 = -X2 + 0.4, -13.6, BACK + 0.3, -23.7
ocx, ocz, ow, od = (OX0 + OX1) / 2, (OZ0 + OZ1) / 2, OX1 - OX0, OZ1 - OZ0
box(S, CONC, (ocx, 1.6, ocz), (ow, 3.2, od))
box(S, CC, (ocx, 4.8, ocz), (ow, 3.2, od))
box(S, STEEL, (ocx, 3.2, ocz), (ow + 0.1, 0.15, od + 0.1))
box(S, STEEL, (ocx, 6.45, ocz), (ow + 0.1, 0.12, od + 0.1))
box(S, WINDOW, (ocx + 1.4, 1.9, OZ1 + 0.02), (3.6, 1.2, 0.06))
box(S, WINDOW, (ocx, 5.0, OZ1 + 0.02), (ow - 1.4, 1.3, 0.06))
box(S, WINDOW, (OX1 + 0.02, 5.0, ocz), (0.06, 1.3, od - 1.4))
box(S, ENAMEL, (OX0 + 1.3, 1.1, OZ1 + 0.03), (1.0, 2.2, 0.08))
for x in [OX0 + 0.1 + i * (ow - 0.2) / 5 for i in range(6)]:
    beam(S, ORANGE, (x, 6.5, OZ1 - 0.1), (x, 7.5, OZ1 - 0.1), 0.06, 0.06)
beam(S, ORANGE, (OX0 + 0.1, 7.5, OZ1 - 0.1), (OX1 - 0.1, 7.5, OZ1 - 0.1), 0.07, 0.07)
for z in [OZ0 + 0.1 + i * (od - 0.2) / 3 for i in range(4)]:
    beam(S, ORANGE, (OX1 - 0.1, 6.5, z), (OX1 - 0.1, 7.5, z), 0.06, 0.06)
beam(S, ORANGE, (OX1 - 0.1, 7.5, OZ0 + 0.1), (OX1 - 0.1, 7.5, OZ1 - 0.1), 0.07, 0.07)

# fittings over the app's lamps and spots
for x, z in LAMPS:
    top = min(roof_y(x) - 0.3, 18.5 if z > PL0 else 99)
    cyl(S, ENAMEL, (x, H - 2.2 + 0.2, z), (x, H - 2.2 + 0.8, z), 0.8, 0.25, seg=16)
    cyl(S, STEEL, (x, H - 2.2 + 0.8, z), (x, top, z), 0.03, seg=6)
for x, z in SPOTS:
    box(S, ENAMEL, (x, H - 1.5 + 0.4, z), (0.6, 0.4, 0.6))
    cyl(S, STEEL, (x, H - 1.5 + 0.6, z), (x, roof_y(x) - 0.3, z), 0.03, seg=6)

# paint and signs
box(S, HAZ, (0, 1.15, BACK + 0.22), (W - 1.2, 0.5, 0.04))
text(S, SIGN, LABELS["back_wall"], 2.6, (0, 12.5, BACK + 0.2 + 0.035), K.R_FRONT, 0.03)
text(S, SIGN, LABELS["left_wall"], 0.9, (-X2 + 0.2 + 0.025, 11.5, -14), K.R_LEFT, 0.02)
text(S, SIGN, LABELS["right_wall"], 0.9, (X2 - 0.2 - 0.025, 11.5, -14), K.R_RIGHT, 0.02)
text(S, SIGN, LABELS["right_wall_low"], 0.45, (X2 - 0.2 - 0.025, 2.6, -2), K.R_RIGHT, 0.015)

# ---- the portal -----------------------------------------------------------------------------------------------------------
P = Group("Portal")
for sx in (-1, 1):
    xc = sx * (OPEN + PX) / 2
    box(P, CC, (xc, PH / 2, (PZ0 + PZ1) / 2), (PX - OPEN, PH, PZ1 - PZ0))
box(P, CC, (0, (DOOR_H + PH) / 2, (PL0 + PZ1) / 2), (2 * OPEN, PH - DOOR_H, PZ1 - PL0))
# header band, coping
box(P, CC, (0, 21.5, PZ1 + 0.45), (2 * OPEN + 3.5, 6.0, 0.9))
box(P, CCD, (0, PH + 0.5, (PZ0 + PZ1) / 2 + 0.5), (2 * PX + 2.0, 1.0, PZ1 - PZ0 + 2.0))
# raked fins above the header
nf = 19
for i in range(nf):
    x = -42 + i * 84 / (nf - 1)
    prism_x(P, CC, [(24.5, PZ1), (24.5, PZ1 + 2.0), (PH - 2.5, PZ1 + 0.9), (PH - 2.5, PZ1)], x - 0.55, x + 0.55)
box(P, CCD, (0, 24.6, PZ1 + 1.05), (86.0, 0.25, 2.1))
# battered buttresses
for sx in (-1, 1):
    pts = [(sx * PX, 0), (sx * (PX + 14), 0), (sx * (PX + 2.5), PH - 4), (sx * PX, PH - 4)]
    if sx < 0:
        pts = list(reversed(pts))
    prism_z(P, CC, pts, PZ0, PZ1 - 1.5)
# steel jambs, hazard bases, floodlights
for sx in (-1, 1):
    box(P, STEEL, (sx * (OPEN + 0.35), DOOR_H / 2, PZ1 - 0.45), (0.7, DOOR_H, 0.9))
    box(P, HAZ, (sx * (OPEN + 0.35), 0.8, PZ1 - 0.4), (0.78, 1.6, 0.98))
    box(P, STEEL, (sx * (OPEN + 0.35), DOOR_H / 2, MOUTH + 0.6), (0.7, DOOR_H, 0.6))
box(P, STEEL, (0, DOOR_H + 0.25, PZ1 - 0.45), (2 * OPEN + 1.4, 0.5, 0.9))
for i in range(6):
    x = -18 + i * 7.2
    box(P, ENAMEL, (x, DOOR_H - 0.3, PZ1 - 0.6), (1.2, 0.5, 0.7))
    box(P, FLOOD, (x, DOOR_H - 0.57, PZ1 - 0.6), (1.0, 0.05, 0.55))
box(P, STEEL, (0, 0.06, MOUTH), (2 * PX - 4, 0.12, 0.3))                           # floor track into the pockets
text(P, SIGN, "H-01", 3.2, (PX - 12, 9.0, PZ1 + 0.03), K.R_FRONT, 0.03)

# ---- sliding doors ---------------------------------------------------------------------------------------------------------
DOORS = []
for name, sx, num in (("DoorL", -1, "1"), ("DoorR", 1, "2")):
    g = Group(name)
    c = (sx * W / 4, DOOR_H / 2, MOUTH)
    o = V(*c)
    box(g, DOOR, c, (W / 2, DOOR_H, 0.36), origin=o)
    for k in range(1, 6):
        box(g, STEEL, (c[0], k * DOOR_H / 6, MOUTH + 0.22), (W / 2, 0.22, 0.12), origin=o)
    box(g, STEEL, (c[0], 0.2, MOUTH), (W / 2, 0.4, 0.5), origin=o)
    # X-braced frame on the outside face
    x0, x1 = c[0] - W / 4 + 0.3, c[0] + W / 4 - 0.3
    xm = (x0 + x1) / 2
    for xa, xb in ((x0, xm), (xm, x1)):
        beam(g, STEEL, (xa, 0.4, MOUTH + 0.3), (xb, DOOR_H - 0.4, MOUTH + 0.3), 0.14, 0.14, origin=o)
        beam(g, STEEL, (xb, 0.4, MOUTH + 0.3), (xa, DOOR_H - 0.4, MOUTH + 0.3), 0.14, 0.14, origin=o)
    for xv in (x0, xm, x1):
        beam(g, STEEL, (xv, 0.2, MOUTH + 0.3), (xv, DOOR_H - 0.2, MOUTH + 0.3), 0.2, 0.2, origin=o)
    box(g, HAZ, (c[0] - sx * (W / 4 - 0.4), DOOR_H / 2, MOUTH), (0.8, DOOR_H, 0.42), origin=o)
    text(g, SIGN, num, 4.5, (c[0] - sx * 4.5, 12.5, MOUTH + 0.18 + 0.03), K.R_FRONT, 0.03, origin=o)
    DOORS.append((g, o))

# ---- finish ------------------------------------------------------------------------------------------------------------------
root = K.make_root("Hangar02", "hangar-02")
dense = {CC, CCD, CONC, DOOR}
objs = [K.realize(S, root, dense=dense, cut=2.0, bounds=(-62, 62)),
        K.realize(P, root, dense=dense, cut=2.0, bounds=(-62, 62))]
objs += [K.realize(g, root, location=o, dense=dense, cut=2.0, bounds=(-62, 62)) for g, o in DOORS]
K.box_uvs(objs)
K.bake_vertex_ao(objs, distance=4.0, samples=32, skip={LIGHT, FLOOD, WINDOW, SIGN})
tris, kb = K.export(args.out, root, objs)
print(f"RESULT model=hangar-02 tris={tris} size_kb={kb} out={args.out}")
