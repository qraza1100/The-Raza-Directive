"""The base perimeter: fence post with a Y outrigger, guard tower, gate booth, boom barrier, warning sign.

    blender --background --factory-startup --python-exit-code 1 --python perimeter_build.py -- --out build/env/perimeter.glb

Roots (each at the origin, base at y = 0, three.js axes):
  FencePost    galvanised 2.6 m post, Y outrigger on top (arms toward -z = outside and +z = inside); the app runs
               chain-link panels, barbed strands and a razor coil between posts (js/world/perimeter.js)
  GuardTower   6 m steel tower, cabin with windows, corrugated roof, ladder on +z, searchlight (child "Searchlight")
  GateBooth    guard booth, windows all round, door on +x
  BoomBarrier  post and a red/white arm along +x (child "Arm": raise about z)
  GateSign     "MILITARY AREA / NO ENTRY" board on two legs
"""
import argparse
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).parent))
import bkit as K  # noqa: E402
from bkit import V, box, cyl, beam, Group, realize  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--out", default=str(Path(__file__).parent / "build" / "env" / "perimeter.glb"))
args = ap.parse_args(argv)
K.setup(Path(__file__).parent / "build" / "tex")
scene = K.scene

GALV = K.flat_mat("galvanised", (150, 154, 156), 0.45, 0.85)
STEEL = K.tex_mat("steel", "steel", 1.2)
CONC = K.tex_mat("concrete", "concrete", 2.0)
OLIVE = K.flat_mat("tower_olive", (70, 76, 54), 0.8, 0.1)
ROOF = K.flat_mat("roof_sheet", (88, 92, 90), 0.55, 0.6)
GLASS = K.flat_mat("booth_glass", (24, 32, 38), 0.08, 0.3)
RED = K.flat_mat("barrier_red", (196, 30, 26), 0.5)
WHITE = K.flat_mat("barrier_white", (232, 232, 226), 0.5)
SIGNW = K.flat_mat("sign_white", (236, 236, 230), 0.6)
SIGNR = K.flat_mat("sign_red", (186, 24, 22), 0.55)
BLACK = K.flat_mat("sign_black", (20, 20, 20), 0.7)
LAMP = K.flat_mat("searchlamp", (240, 236, 220), 0.25, emit=(255, 244, 220), strength=2.0)
ROOTS, OBJS = [], []


def root(name):
    r = bpy.data.objects.new(name, None)
    scene.collection.objects.link(r)
    ROOTS.append(r)
    return r


def child(name, parent, at):
    e = bpy.data.objects.new(name, None)
    scene.collection.objects.link(e)
    e.parent = parent
    e.location = V(*at)
    return e


def done(g, parent):
    ob = realize(g, parent, location=Vector((0, 0, 0)))
    OBJS.append(ob)
    return ob


# ---- fence post with a Y outrigger -----------------------------------------------------------------------------------
R = root("FencePost")
g = Group("FencePost_mesh")
cyl(g, GALV, (0, -0.4, 0), (0, 2.6, 0), 0.03, seg=8)
cyl(g, GALV, (0, 2.6, 0), (0, 2.63, 0), 0.036, seg=8)
for s in (-1, 1):                                                       # Y arms, 45 degrees out each way
    beam(g, GALV, (0, 2.55, 0), (0, 3.08, s * 0.5), 0.035, 0.035)
cyl(g, CONC, (0, -0.02, 0), (0, 0.06, 0), 0.12, seg=8)                  # footing collar
done(g, R)

# ---- guard tower ------------------------------------------------------------------------------------------------------
R = root("GuardTower")
g = Group("GuardTower_mesh")
H, B, T = 6.0, 1.6, 1.25                    # floor height, half-span at the foot, half-span at the top
for sx in (-1, 1):
    for sz in (-1, 1):
        beam(g, OLIVE, (sx * B, 0, sz * B), (sx * T, H, sz * T), 0.14, 0.14)
        box(g, CONC, (sx * B, 0.15, sz * B), (0.5, 0.3, 0.5))
for k in range(3):                                                      # cross bracing per face
    y0, y1 = k * H / 3, (k + 1) * H / 3
    w0, w1 = B + (T - B) * y0 / H, B + (T - B) * y1 / H
    for s in (-1, 1):
        beam(g, OLIVE, (-w0, y0, s * w0), (w1, y1, s * w1), 0.06, 0.06)
        beam(g, OLIVE, (w0, y0, s * w0), (-w1, y1, s * w1), 0.06, 0.06)
        beam(g, OLIVE, (s * w0, y0, -w0), (s * w1, y1, w1), 0.06, 0.06)
        beam(g, OLIVE, (s * w0, y0, w0), (s * w1, y1, -w1), 0.06, 0.06)
C = 1.45                                                                # cabin half-size
box(g, OLIVE, (0, H, 0), (2 * C + 0.3, 0.16, 2 * C + 0.3))              # deck
for s in (-1, 1):                                                       # walls below the windows, posts, windows
    box(g, OLIVE, (0, H + 0.55, s * C), (2 * C, 1.1, 0.08))
    box(g, OLIVE, (s * C, H + 0.55, 0), (0.08, 1.1, 2 * C))
    box(g, GLASS, (0, H + 1.55, s * C), (2 * C - 0.2, 0.9, 0.04))
    box(g, GLASS, (s * C, H + 1.55, 0), (0.04, 0.9, 2 * C - 0.2))
    for t in (-1, 1):
        box(g, OLIVE, (s * C, H + 1.3, t * C), (0.12, 2.6, 0.12))
box(g, OLIVE, (0, H + 2.1, 0), (2 * C, 0.2, 2 * C))
for k in range(9):                                                      # corrugated roof, a little pitched
    x = -C - 0.25 + k * (2 * C + 0.5) / 8
    box(g, ROOF, (x, H + 2.32, 0), (0.18, 0.08, 2 * C + 0.6), rot=None)
for k in range(12):                                                     # ladder on +z
    y = 0.4 + k * 0.48
    beam(g, OLIVE, (-0.3, y, B + 0.25 - (B - T) * y / H), (0.3, y, B + 0.25 - (B - T) * y / H), 0.04, 0.04)
for s in (-1, 1):
    beam(g, OLIVE, (s * 0.3, 0, B + 0.25), (s * 0.3, H, T + 0.25), 0.06, 0.06)
done(g, R)
SL = child("Searchlight", R, (C - 0.2, H + 2.5, C - 0.2))
g = Group("Searchlight_mesh")
cyl(g, OLIVE, (0, -0.2, 0), (0, 0.05, 0), 0.06, seg=8)
cyl(g, OLIVE, (-0.2, 0.18, 0), (0.25, 0.18, 0), 0.2, 0.22, seg=14)
cyl(g, LAMP, (0.25, 0.18, 0), (0.27, 0.18, 0), 0.19, seg=14)
done(g, SL)

# ---- gate booth --------------------------------------------------------------------------------------------------------
R = root("GateBooth")
g = Group("GateBooth_mesh")
box(g, CONC, (0, 0.08, 0), (2.8, 0.16, 2.4))
for s in (-1, 1):
    box(g, WHITE, (0, 0.6, s * 1.0), (2.2, 0.9, 0.1))
    box(g, WHITE, (s * 1.1, 0.6, 0), (0.1, 0.9, 2.0))
    box(g, GLASS, (0, 1.55, s * 1.0), (2.0, 1.0, 0.04))
    box(g, GLASS, (s * 1.1, 1.55, 0), (0.04, 1.0, 1.8))
    for t in (-1, 1):
        box(g, WHITE, (s * 1.1, 1.25, t * 1.0), (0.12, 2.5, 0.12))
box(g, WHITE, (1.12, 1.05, 0.45), (0.04, 2.0, 0.8))                       # door
box(g, ROOF, (0, 2.55, 0), (2.8, 0.14, 2.6))
box(g, RED, (0, 2.42, 0), (2.4, 0.16, 2.2))
done(g, R)

# ---- boom barrier --------------------------------------------------------------------------------------------------------
R = root("BoomBarrier")
g = Group("BoomBarrier_mesh")
box(g, WHITE, (0, 0.5, 0), (0.4, 1.0, 0.4))
box(g, RED, (0, 1.02, 0), (0.42, 0.06, 0.42))
box(g, CONC, (6.4, 0.45, 0), (0.12, 0.9, 0.12))                          # rest post at the far end
done(g, R)
ARM = child("Arm", R, (0, 0.92, 0))
g = Group("Arm_mesh")
for k in range(10):
    box(g, RED if k % 2 == 0 else WHITE, (0.35 + k * 0.6, 0, 0), (0.6, 0.1, 0.08))
done(g, ARM)

UPRIGHT = Matrix.Rotation(math.radians(90), 4, "X")      # text faces three.js +z
# ---- warning sign ----------------------------------------------------------------------------------------------------------
R = root("GateSign")
g = Group("GateSign_mesh")
for s in (-1, 1):
    cyl(g, GALV, (s * 0.9, 0, 0), (s * 0.9, 2.4, 0), 0.04, seg=8)
box(g, SIGNW, (0, 1.75, 0.05), (2.2, 1.1, 0.04))
box(g, SIGNR, (0, 2.12, 0.075), (2.2, 0.36, 0.01))
K.text(g, WHITE, "MILITARY AREA", 0.2, (0, 2.07, 0.085), UPRIGHT, depth=0.005)
K.text(g, BLACK, "NO ENTRY", 0.26, (0, 1.68, 0.075), UPRIGHT, depth=0.005)
K.text(g, BLACK, "USE OF DEADLY FORCE AUTHORISED", 0.085, (0, 1.36, 0.075), UPRIGHT, depth=0.005)
done(g, R)

# ---- export ---------------------------------------------------------------------------------------------------------------------
K.box_uvs(OBJS)
for r in ROOTS:
    r.location = (0, 0, 0)
bpy.ops.object.select_all(action="SELECT")
out = Path(args.out)
out.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
                          export_image_format="WEBP", export_image_quality=85, export_extras=True,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in OBJS)
print(f"RESULT perimeter.glb roots={[r.name for r in ROOTS]} tris={tris} kb={out.stat().st_size // 1024}")
