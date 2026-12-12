"""Military vehicles, launchers and base furniture for the airbase (hard-surface, procedural camo).

    python camo_tex.py            (textures first: build/tex/camo, canvas, sandbag)
    blender --background --factory-startup --python-exit-code 1 --python vehicles_build.py -- --out build/env/military.glb

Roots (each at the origin, front along three.js +x, base at y = 0):
  Truck        6x6 cargo truck with a canvas tilt
  RadarTruck   truck with an equipment shelter, a mast and a phased-array head (child "RadarHead": spin about y)
  MissileTEL   8x8 transporter-erector-launcher (child "LauncherPivot": raise about z)
  SamLauncher  interceptor-missile launcher trailer with jacks (child "LauncherPivot": raise about z)
  Jeep         4x4 utility vehicle
  BeaconPole, SirenPole, SandbagRing, JerseyBarrier
Empties named BeaconMount* mark amber beacons (the app adds the rotating beams there).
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
ap.add_argument("--out", default=str(Path(__file__).parent / "build" / "env" / "military.glb"))
args = ap.parse_args(argv)
K.setup(Path(__file__).parent / "build" / "tex")
scene = K.scene

CAMO = K.tex_mat("camo", "camo", 2.5)
CANVAS = K.tex_mat("canvas", "canvas", 1.6)
SAND = K.tex_mat("sandbag", "sandbag", 0.9)
STEEL = K.tex_mat("steel", "steel", 1.2)
CONC = K.tex_mat("concrete", "concrete", 2.0)
RUB = K.flat_mat("rubber", (24, 24, 24), 0.93)
GLASS = K.flat_mat("glass_dark", (20, 26, 30), 0.12, 0.4)
LAMP = K.flat_mat("headlamp", (230, 225, 205), 0.25, emit=(255, 244, 214), strength=1.5)
AMBER = K.flat_mat("beacon_amber", (255, 150, 30), 0.3, emit=(255, 140, 20), strength=5.0)
ARRAY = K.flat_mat("radar_face", (46, 50, 52), 0.55, 0.2)
ROOTS, OBJS = [], []


def root(name):
    r = bpy.data.objects.new(name, None)
    scene.collection.objects.link(r)
    r["cp_military"] = 1
    ROOTS.append(r)
    return r


def pivot(name, parent, at):
    e = bpy.data.objects.new(name, None)
    scene.collection.objects.link(e)
    e.parent = parent
    e.location = V(*at)
    return e


def mount(parent, at):
    e = bpy.data.objects.new("BeaconMount", None)
    scene.collection.objects.link(e)
    e.parent = parent
    e.location = V(*at)


def done(g, parent, origin=None):
    ob = realize(g, parent, location=Vector((0, 0, 0)))
    OBJS.append(ob)
    return ob


def wheels(g, xs, half, r, w):
    for x in xs:
        for s in (-1, 1):
            z = s * half
            cyl(g, RUB, (x, r, z - w / 2), (x, r, z + w / 2), r, seg=20)
            cyl(g, STEEL, (x, r, z - s * w * 0.1), (x, r, z + s * (w / 2 + 0.03)), r * 0.52, seg=10)
            cyl(g, STEEL, (x, r, z + s * (w / 2 + 0.03)), (x, r, z + s * (w / 2 + 0.08)), r * 0.2, seg=8)


def cab(g, x, w, y0, h=1.75, l=1.9):
    box(g, CAMO, (x, y0 + h / 2, 0), (l, h, w))
    box(g, GLASS, (x + l / 2 + 0.01, y0 + h * 0.68, 0), (0.04, h * 0.4, w * 0.84))
    for s in (-1, 1):
        box(g, GLASS, (x + l * 0.12, y0 + h * 0.68, s * (w / 2 + 0.01)), (l * 0.5, h * 0.36, 0.04))
        box(g, STEEL, (x + l / 2 - 0.05, y0 + h * 0.62, s * (w / 2 + 0.18)), (0.05, 0.34, 0.2))       # mirrors
        box(g, LAMP, (x + l / 2 + 0.73, y0 + 0.5, s * w * 0.34), (0.04, 0.16, 0.24))                   # headlamps
        box(g, CAMO, (x - l * 0.1, y0 - 0.15, s * (w / 2 - 0.05)), (0.5, 0.12, 0.2))                   # step
    box(g, CAMO, (x + l / 2 + 0.35, y0 + 0.42, 0), (0.7, 0.84, w * 0.96))                              # engine bay
    box(g, STEEL, (x + l / 2 + 0.6, y0 + 0.45, 0), (0.06, 0.5, w * 0.6))                                # grille
    box(g, STEEL, (x + l / 2 + 0.76, y0 + 0.1, 0), (0.18, 0.28, w + 0.12))                              # bumper
    box(g, CAMO, (x, y0 + h + 0.04, 0), (l * 0.96, 0.08, w * 0.96))                                     # roof lip


def chassis(g, length, y, half):
    box(g, STEEL, (0, y, half * 0.45), (length, 0.26, 0.16))
    box(g, STEEL, (0, y, -half * 0.45), (length, 0.26, 0.16))
    for x in (-length * 0.4, 0, length * 0.4):
        box(g, STEEL, (x, y, 0), (0.12, 0.2, half * 0.9))


# ---- cargo truck ----------------------------------------------------------------------------------------------------
def truck(name, shelter=False):
    R = root(name)
    g = Group(name + "_body")
    chassis(g, 7.6, 1.0, 1.1)
    wheels(g, (2.55, -1.35, -2.65), 1.02, 0.56, 0.42)
    for x in (2.55, -2.0):
        for s in (-1, 1):
            box(g, CAMO, (x, 1.24, s * 1.05), (1.3 if x > 0 else 2.6, 0.07, 0.5))
    cab(g, 2.75, 2.45, 1.12)
    cyl(g, STEEL, (1.72, 1.4, 1.17), (1.72, 3.45, 1.17), 0.06, seg=8)                                    # exhaust
    cyl(g, STEEL, (1.2, 0.85, -1.05), (2.2, 0.85, -1.05), 0.28, seg=12)                                  # fuel tank
    if not shelter:
        box(g, CAMO, (-1.2, 1.38, 0), (5.2, 0.3, 2.5))
        for s in (-1, 1):
            box(g, CAMO, (-1.2, 1.85, s * 1.22), (5.2, 0.65, 0.05))
        box(g, CANVAS, (-1.2, 2.75, 0), (5.1, 1.5, 2.42))
        cyl(g, CANVAS, (-3.74, 3.5, 0), (1.34, 3.5, 0), 1.21, seg=16)
        for x in (-3.4, -2.2, -1.0, 0.2):
            box(g, CANVAS, (x, 3.1, 0), (0.06, 1.95, 2.46))
        cyl(g, RUB, (1.55, 2.0, -0.9), (1.55, 2.0, -0.52), 0.5, seg=16)                                  # spare
    else:
        box(g, CAMO, (-1.3, 1.36, 0), (5.0, 0.28, 2.5))
        box(g, CAMO, (-1.3, 2.62, 0), (4.8, 2.3, 2.45))                                                   # shelter
        box(g, STEEL, (-3.73, 2.4, 0.4), (0.05, 1.8, 0.9))                                                # rear door
        for k in range(3):
            box(g, STEEL, (-1.0 + k * 0.9, 3.25, 1.24), (0.6, 0.35, 0.04))                                # vents
        box(g, STEEL, (0.9, 3.0, -1.0), (0.5, 0.6, 0.5))                                                  # A/C unit
        for k in range(6):
            beam(g, STEEL, (-3.78, 1.4 + k * 0.4, -0.9), (-3.78, 1.4 + k * 0.4, -0.5), 0.04, 0.04)         # ladder rungs
        beam(g, STEEL, (-3.8, 1.4, -0.9), (-3.8, 3.8, -0.9), 0.05, 0.05)
        beam(g, STEEL, (-3.8, 1.4, -0.5), (-3.8, 3.8, -0.5), 0.05, 0.05)
        cyl(g, STEEL, (-3.0, 3.75, 0), (-3.0, 5.0, 0), 0.17, seg=12)                                     # mast
        mount(R, (2.75, 3.0, 0.7))
    done(g, R)
    if shelter:
        P = pivot("RadarHead", R, (-3.0, 5.0, 0))
        h = Group("RadarHead_mesh")
        o = V(-3.0, 5.0, 0)
        cyl(h, STEEL, (-3.0, 5.0, 0), (-3.0, 5.45, 0), 0.38, seg=14, origin=o)
        tilt = Matrix.Rotation(math.radians(-16), 4, "Y")
        box(h, ARRAY, (-2.7, 6.45, 0), (0.2, 2.0, 3.1), rot=tilt, origin=o)
        box(h, STEEL, (-2.85, 6.45, 0), (0.12, 2.15, 3.25), rot=tilt, origin=o)
        box(h, STEEL, (-2.45, 7.6, 0), (0.12, 0.16, 3.4), origin=o)                                       # IFF bar
        for s in (-1, 1):
            beam(h, STEEL, (-3.0, 5.45, s * 0.3), (-2.8, 6.0, s * 1.2), 0.08, 0.08, origin=o)
        ob = realize(h, P, location=Vector((0, 0, 0)))
        OBJS.append(ob)


truck("Truck")
truck("RadarTruck", shelter=True)


# ---- missile TEL (8x8) -----------------------------------------------------------------------------------------------
def tel():
    R = root("MissileTEL")
    g = Group("MissileTEL_body")
    chassis(g, 10.8, 1.12, 1.2)
    wheels(g, (4.1, 2.65, -2.0, -3.45), 1.15, 0.62, 0.48)
    cab(g, 4.45, 2.75, 1.25, h=1.8, l=2.1)
    box(g, CAMO, (-0.9, 1.55, 0), (7.6, 0.42, 2.8))
    for x in (-4.6, 0.3, 2.4):                                                                             # cradle
        for s in (-1, 1):
            beam(g, STEEL, (x, 1.75, s * 1.0), (x, 2.25, s * 0.95), 0.14, 0.14)
    for x in (-4.9, 3.0):                                                                                  # jacks
        for s in (-1, 1):
            box(g, STEEL, (x, 0.95, s * 1.55), (0.25, 1.3, 0.25))
            box(g, STEEL, (x, 0.32, s * 1.55), (0.6, 0.08, 0.6))
    box(g, CAMO, (2.0, 2.15, 0), (1.2, 1.0, 2.6))                                                          # crew box
    mount(R, (4.45, 3.15, 0.8))
    done(g, R)
    P = pivot("LauncherPivot", R, (-4.6, 2.25, 0))
    h = Group("Launcher_mesh")
    o = V(-4.6, 2.25, 0)
    for row in (0, 1):
        for s in (-1, 1):
            y = 2.25 + 0.42 + row * 0.8
            cyl(h, CAMO, (-4.5, y, s * 0.42), (3.1, y, s * 0.42), 0.37, seg=16, origin=o)
            cyl(h, STEEL, (3.1, y, s * 0.42), (3.18, y, s * 0.42), 0.33, seg=16, origin=o)
    for x in (-4.0, -1.0, 2.0):
        box(h, STEEL, (x, 3.07, 0), (0.22, 1.75, 1.75), origin=o)
    ob = realize(h, P, location=Vector((0, 0, 0)))
    OBJS.append(ob)


tel()


# ---- interceptor (SAM) launcher trailer ---------------------------------------------------------------------------------
def sam():
    R = root("SamLauncher")
    g = Group("SamLauncher_body")
    box(g, STEEL, (0, 0.95, 0), (7.0, 0.25, 0.9))
    box(g, CAMO, (-0.2, 1.2, 0), (6.6, 0.25, 2.6))
    wheels(g, (-1.8, -3.0), 1.05, 0.5, 0.38)
    beam(g, STEEL, (3.4, 0.95, 0), (4.7, 0.62, 0), 0.16, 0.16)
    for x in (-3.1, 2.9):
        for s in (-1, 1):
            beam(g, STEEL, (x, 1.1, s * 1.2), (x, 0.1, s * 1.7), 0.14, 0.14)
            box(g, STEEL, (x, 0.05, s * 1.7), (0.55, 0.08, 0.55))
    box(g, CAMO, (2.5, 1.8, 0), (1.1, 1.0, 1.9))                                                           # generator
    for k in range(4):
        box(g, STEEL, (2.5, 1.75, 0.96), (0.9, 0.06, 0.02 + 0.0 * k))
    done(g, R)
    P = pivot("LauncherPivot", R, (-3.0, 1.55, 0))
    h = Group("SamLauncher_mesh")
    o = V(-3.0, 1.55, 0)
    for row in (0, 1):
        for s in (-1, 1):
            box(h, CAMO, (0.1, 1.95 + row * 0.74, s * 0.38), (6.2, 0.7, 0.7), origin=o)
            box(h, STEEL, (3.22, 1.95 + row * 0.74, s * 0.38), (0.05, 0.6, 0.6), origin=o)
    for x in (-2.0, 0.6, 2.8):
        box(h, STEEL, (x, 2.32, 0), (0.2, 1.62, 1.6), origin=o)
    ob = realize(h, P, location=Vector((0, 0, 0)))
    OBJS.append(ob)


sam()


# ---- jeep ------------------------------------------------------------------------------------------------------------
def jeep():
    R = root("Jeep")
    g = Group("Jeep_body")
    wheels(g, (1.45, -1.45), 0.92, 0.42, 0.33)
    box(g, CAMO, (0, 0.88, 0), (4.4, 0.62, 2.05))
    box(g, CAMO, (1.45, 1.28, 0), (1.5, 0.2, 1.95))
    box(g, CAMO, (-0.65, 1.6, 0), (2.5, 0.85, 1.98))
    box(g, GLASS, (0.62, 1.6, 0), (0.04, 0.55, 1.8))
    for s in (-1, 1):
        box(g, GLASS, (-0.4, 1.66, s * 1.0), (1.6, 0.42, 0.04))
        box(g, CAMO, (1.45, 1.05, s * 1.0), (1.05, 0.08, 0.36))
        box(g, CAMO, (-1.45, 1.05, s * 1.0), (1.05, 0.08, 0.36))
        box(g, LAMP, (2.22, 1.0, s * 0.72), (0.03, 0.14, 0.2))
    box(g, STEEL, (2.28, 0.62, 0), (0.15, 0.2, 2.15))
    cyl(g, RUB, (-2.32, 1.15, -0.2), (-2.32, 1.15, 0.12), 0.4, seg=16)
    cyl(g, STEEL, (-1.6, 2.0, 0.85), (-1.6, 4.4, 0.85), 0.012, seg=5)                                      # antenna
    done(g, R)


jeep()


# ---- beacon pole, siren pole ------------------------------------------------------------------------------------------
R = root("BeaconPole")
g = Group("BeaconPole_mesh")
box(g, CONC, (0, 0.2, 0), (0.6, 0.4, 0.6))
cyl(g, STEEL, (0, 0.4, 0), (0, 4.5, 0), 0.07, seg=8)
cyl(g, STEEL, (0, 4.5, 0), (0, 4.6, 0), 0.15, seg=12)
sphere(g, AMBER, (0, 4.6, 0), 0.15, seg=14, rings=8, hemi=True)
mount(R, (0, 4.68, 0))
done(g, R)

R = root("SirenPole")
g = Group("SirenPole_mesh")
box(g, CONC, (0, 0.25, 0), (0.7, 0.5, 0.7))
cyl(g, STEEL, (0, 0.5, 0), (0, 6.2, 0), 0.09, 0.07, seg=8)
box(g, STEEL, (0, 1.4, 0.12), (0.35, 0.5, 0.2))
for s in (-1, 1):
    cyl(g, STEEL, (0, 5.9, 0), (s * 0.85, 5.9, 0), 0.07, 0.36, seg=14)
    cyl(g, STEEL, (0, 5.4, 0), (0, 5.4, s * 0.85), 0.07, 0.36, seg=14)
sphere(g, AMBER, (0, 6.25, 0), 0.12, seg=12, rings=8, hemi=True)
mount(R, (0, 6.3, 0))
done(g, R)

# ---- sandbag revetment ring and a jersey barrier ----------------------------------------------------------------------
R = root("SandbagRing")
g = Group("SandbagRing_mesh")
RAD = 5.4
for layer in range(3):
    n = 30
    for k in range(n):
        a = (k + 0.5 * (layer % 2)) / n * 2 * math.pi
        if abs(math.sin(a / 2) ) < 0.1:                                                                    # entrance gap
            continue
        c = (RAD * math.cos(a), 0.17 + layer * 0.31, RAD * math.sin(a))
        box(g, SAND, c, (1.1, 0.32, 0.55), rot=K.yaw(-math.degrees(a) + 90))
done(g, R)

R = root("JerseyBarrier")
g = Group("JerseyBarrier_mesh")
prism_x(g, CONC, [(0.0, -0.3), (0.0, 0.3), (0.25, 0.3), (0.33, 0.1), (0.81, 0.08), (0.81, -0.08), (0.33, -0.1), (0.25, -0.3)], -1.5, 1.5)
done(g, R)

# ---- UVs, export -----------------------------------------------------------------------------------------------------
K.box_uvs(OBJS)
for i, r in enumerate(ROOTS):
    r.location = (0, 0, 0)
bpy.ops.object.select_all(action="SELECT")
out = Path(args.out)
out.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
                          export_image_format="WEBP", export_image_quality=85, export_extras=True,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in OBJS)
print(f"RESULT military.glb roots={[r.name for r in ROOTS]} tris={tris} kb={out.stat().st_size // 1024}")
