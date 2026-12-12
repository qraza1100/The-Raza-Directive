"""The pilot's sidearms and shades: a large-frame .50 pistol (Desert Eagle style) and aviator sunglasses.

    blender --background --factory-startup --python-exit-code 1 --python pistol_build.py -- --out build/env/pistol.glb

Pistol (root "Pistol", three.js axes: barrel +x, up +y, right +z; metres; origin at the trigger, so a spin turns
it round the finger): static frame, barrel, rail, guard, grip; child "Slide" (moves along -x when it cycles);
empties "Muzzle" (bore exit), "Port" (ejection port, right side), "GripPoint" (where the hand holds it).
Shades (root "Shades"): gold wire frame, double bridge, mirrored teardrop lenses; origin between the lenses.
"""
import argparse
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).parent))
import bkit as K  # noqa: E402
from bkit import V, box, cyl, sphere, beam, prism_x, Group, realize  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--out", default=str(Path(__file__).parent / "build" / "env" / "pistol.glb"))
args = ap.parse_args(argv)
K.setup(Path(__file__).parent / "build" / "tex")
scene = K.scene

CHROME = K.flat_mat("pistol_chrome", (196, 198, 200), 0.22, 1.0)
BLACK = K.flat_mat("pistol_black", (24, 25, 27), 0.45, 0.6)
GRIP = K.flat_mat("pistol_grip", (16, 16, 16), 0.85, 0.0)
BORE = K.flat_mat("pistol_bore", (4, 4, 4), 0.6, 0.0)
SIGHT = K.flat_mat("pistol_sight", (230, 230, 230), 0.4, 0.0, emit=(200, 255, 200), strength=0.4)
GOLD = K.flat_mat("shades_gold", (212, 170, 92), 0.25, 1.0)
LENS = K.flat_mat("shades_lens", (12, 14, 18), 0.05, 0.9)
OBJS = []


def empty(name, parent, at):
    e = bpy.data.objects.new(name, None)
    scene.collection.objects.link(e)
    e.parent = parent
    e.location = V(*at)
    return e


def root(name):
    r = bpy.data.objects.new(name, None)
    scene.collection.objects.link(r)
    return r


# ---- pistol -------------------------------------------------------------------------------------------------------
P = root("Pistol")
g = Group("Pistol_frame")
# barrel block: fixed, triangular-ish section (wider at the bottom), polygonal muzzle face
prism_x(g, CHROME, [(0.018, -0.0165), (0.018, 0.0165), (0.05, 0.0125), (0.062, 0.006), (0.062, -0.006), (0.05, -0.0125)], 0.074, 0.205)
cyl(g, BORE, (0.199, 0.04, 0), (0.2065, 0.04, 0), 0.0072, seg=16)                                     # bore
box(g, BLACK, (0.14, 0.066, 0), (0.13, 0.008, 0.016))                                                  # top rail
for k in range(9):
    box(g, BLACK, (0.083 + k * 0.0135, 0.0712, 0), (0.006, 0.003, 0.017))                               # rail ribs
box(g, SIGHT, (0.196, 0.077, 0), (0.008, 0.011, 0.004))                                                 # front sight
# frame / dust cover under the barrel and slide
box(g, BLACK, (0.06, 0.008, 0), (0.17, 0.022, 0.03))
box(g, BLACK, (0.15, 0.002, 0), (0.1, 0.02, 0.029))
# trigger guard: squared front, flat bottom
box(g, BLACK, (0.04, -0.026, 0), (0.006, 0.05, 0.012))
box(g, BLACK, (0.012, -0.05, 0), (0.06, 0.006, 0.012))
box(g, BLACK, (-0.018, -0.03, 0), (0.006, 0.036, 0.012), rot=Matrix.Rotation(math.radians(-14), 4, "Y"))
box(g, BLACK, (0.006, -0.018, 0), (0.005, 0.028, 0.006), rot=Matrix.Rotation(math.radians(-8), 4, "Y"))  # trigger
# grip, raked back ~18 degrees, with wrap-around rubber panels and a magazine baseplate
rake = Matrix.Rotation(math.radians(-18), 4, "Y")
box(g, BLACK, (-0.045, -0.055, 0), (0.05, 0.13, 0.03), rot=rake)
box(g, GRIP, (-0.046, -0.058, 0), (0.054, 0.112, 0.036), rot=rake)
box(g, BLACK, (-0.068, -0.122, 0), (0.06, 0.012, 0.036), rot=rake)
box(g, BLACK, (-0.064, 0.024, 0), (0.016, 0.018, 0.022))                                                  # beaver tail
box(g, BLACK, (-0.054, 0.004, 0.0165), (0.02, 0.008, 0.004))                                            # safety lever
box(g, BLACK, (0.022, 0.006, 0.0165), (0.014, 0.012, 0.003))                                            # slide stop
ob = realize(g, P, location=Vector((0, 0, 0)))
OBJS.append(ob)

# slide: the rear upper half that cycles; serrations at the back, ejection port on the right, rear sight
S = empty("Slide", P, (0, 0, 0))
s = Group("Pistol_slide")
prism_x(s, CHROME, [(0.018, -0.0168), (0.018, 0.0168), (0.056, 0.0145), (0.066, 0.009), (0.066, -0.009), (0.056, -0.0145)], -0.072, 0.075)
for k in range(8):
    x = -0.066 + k * 0.0055
    box(s, BLACK, (x, 0.043, 0.0168), (0.0022, 0.03, 0.0012))
    box(s, BLACK, (x, 0.043, -0.0168), (0.0022, 0.03, 0.0012))
box(s, BORE, (0.022, 0.048, 0.0158), (0.04, 0.014, 0.003))                                               # ejection port
box(s, BLACK, (-0.064, 0.07, 0), (0.008, 0.008, 0.02))                                                    # rear sight
box(s, SIGHT, (-0.064, 0.0745, 0.0055), (0.004, 0.003, 0.003))
box(s, SIGHT, (-0.064, 0.0745, -0.0055), (0.004, 0.003, 0.003))
box(s, BLACK, (-0.076, 0.035, 0), (0.01, 0.022, 0.012))                                                   # hammer
ob = realize(s, S, location=Vector((0, 0, 0)))
OBJS.append(ob)
empty("Muzzle", P, (0.208, 0.04, 0))
empty("Port", P, (0.031, 0.055, 0.02))
empty("GripPoint", P, (-0.042, -0.05, 0))

# ---- aviator shades ------------------------------------------------------------------------------------------------
SH = root("Shades")
h = Group("Shades_mesh")
for sx in (-1, 1):
    cx = sx * 0.034
    # lens: a teardrop, thin and slightly curved (a flattened sphere, wider at the top, dropping toward the nose)
    # frame ring around the lens
    for i in range(16):
        a0, a1 = i / 16 * 2 * math.pi, (i + 1) / 16 * 2 * math.pi
        r0 = (0.029 + 0.003 * math.cos(a0), 0.023 - 0.004 * math.sin(a0))
        r1 = (0.029 + 0.003 * math.cos(a1), 0.023 - 0.004 * math.sin(a1))
        p0 = (cx + r0[0] * math.cos(a0), -0.004 + r0[1] * math.sin(a0), 0.004)
        p1 = (cx + r1[0] * math.cos(a1), -0.004 + r1[1] * math.sin(a1), 0.004)
        beam(h, GOLD, p0, p1, 0.0016, 0.0016)
    beam(h, GOLD, (cx + sx * 0.03, 0.006, 0.003), (sx * 0.078, 0.008, -0.12), 0.0022, 0.0022)          # temples
beam(h, GOLD, (-0.008, 0.012, 0.005), (0.008, 0.012, 0.005), 0.002, 0.002)                             # double bridge
beam(h, GOLD, (-0.012, 0.02, 0.005), (0.012, 0.02, 0.005), 0.002, 0.002)
ob = realize(h, SH, location=Vector((0, 0, 0)))
OBJS.append(ob)
# lenses: each its own flattened sphere (Blender axes here: x right, y depth, z up), placed at its eye
for sx in (-1, 1):
    lg = Group(f"Lens{'R' if sx < 0 else 'L'}")
    sphere(lg, LENS, (0, 0, 0), 1.0, seg=20, rings=12)
    lo = realize(lg, SH, location=Vector((0, 0, 0)))
    lo.data.transform(Matrix.Diagonal((0.028, 0.0055, 0.024, 1)))
    lo.location = V(sx * 0.034, -0.004, 0.002)
    OBJS.append(lo)

# ---- export ---------------------------------------------------------------------------------------------------------
K.box_uvs(OBJS)
bpy.ops.object.select_all(action="SELECT")
out = Path(args.out)
out.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
                          export_extras=True)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in OBJS)
print(f"RESULT pistol.glb tris={tris} kb={out.stat().st_size // 1024}")

