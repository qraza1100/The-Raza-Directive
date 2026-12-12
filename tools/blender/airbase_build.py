"""The airbase around the hangar (reference: golden-hour alpine airbase), in scene coordinates.

    python airfield_tex.py build/tex 4096        # ground layout first
    blender --background --factory-startup --python-exit-code 1 --python airbase_build.py -- [--out build/airbase.glb]

Ground: one mesh over x -300..300, z 10..780 with the unique layout texture (UV0) and a tiling concrete normal map
(UV1). Structures: hardened aircraft shelters, blast walls, control tower + operations block, radomes, a comms mast on
the cliff top (terrain_fn heights), floodlight masts, sheds, vehicles, cones, ground crew, edge lights.
Empties named JetSlot_* (extras cp_jet_slot, yaw) mark where the app parks extra copies of the jet.
"""

import argparse
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import airfield_tex as AF  # noqa: E402
import bkit as K  # noqa: E402
import terrain_fn as tf  # noqa: E402
from bkit import Group, V, arch, beam, box, cyl, prism_z, sphere, text  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--tex", default=str(HERE / "build" / "tex"))
ap.add_argument("--out", default=str(HERE / "build" / "airbase.glb"))
args = ap.parse_args(argv)
K.setup(args.tex)
rnd = random.Random(3)

CC = K.tex_mat("ab_concrete", "castconc", 2.4)
CCD = K.tex_mat("ab_concrete_dark", "castconc_dark", 2.4)
STEEL = K.tex_mat("ab_steel", "steel", 1.0)
HAZ = K.tex_mat("ab_hazard", "hazard", 1.0)
WALL = K.tex_mat("ab_cladding", "wall", 2.0)
ROOF = K.tex_mat("ab_roof", "roof", 2.0)
K.UVSWAP.add(ROOF)
GLASS = K.flat_mat("ab_glass", (22, 30, 36), 0.06, 0.3)
RADOME = K.flat_mat("ab_radome", (226, 226, 220), 0.55)
WHITE = K.flat_mat("ab_white", (214, 216, 212), 0.45)
YELLOW = K.flat_mat("ab_yellow", (222, 168, 22), 0.5)
ORANGE = K.flat_mat("ab_orange", (232, 92, 22), 0.55)
TIRE = K.flat_mat("ab_tire", (20, 20, 20), 0.9)
DARK = K.flat_mat("ab_dark", (34, 38, 40), 0.6)
OLIVE = K.flat_mat("ab_olive", (72, 78, 52), 0.85)
HIVIS = K.flat_mat("ab_hivis", (196, 226, 40), 0.6, 0, emit=(150, 180, 20), strength=0.15)
SKIN = K.flat_mat("ab_skin", (150, 108, 84), 0.6)
WINDOW = K.flat_mat("ab_window", (40, 36, 30), 0.2, 0.0, emit=(255, 186, 120), strength=0.5)
EDGE = K.flat_mat("ab_edgelight", (240, 200, 140), 0.3, 0, emit=(255, 196, 120), strength=3.0)
FLOODHEAD = K.flat_mat("ab_floodhead", (240, 236, 220), 0.3, 0, emit=(255, 238, 210), strength=2.5)

S = Group("Airbase")

# ---- hardened aircraft shelters ---------------------------------------------------------------------------------------
for (hx, hz, yawd) in AF.HAS:
    sgn = 1 if yawd > 0 else -1                 # opening faces +x (left side) or -x (right side)
    span, rise, length, thick = 26.0, 11.0, 34.0, 1.3
    arch(S, CC, hx, hz, span, rise, length, thick, seg=16, along="x")
    back = hx - sgn * length / 2
    ring = [((span / 2 + thick) * math.cos(math.pi * i / 16), (rise + thick) * math.sin(math.pi * i / 16)) for i in range(17)]
    pts = [(hz + u, y) for u, y in ring]
    # back wall (closing the vault), as a prism along x
    a = [S.bm.verts.new(V(back - sgn * 0.0, y, z_)) for z_, y in pts]
    b = [S.bm.verts.new(V(back + sgn * 1.2, y, z_)) for z_, y in pts]
    S.bm.faces.new(a)
    S.bm.faces.new(list(reversed(b)))
    for i in range(len(a) - 1):
        S.bm.faces.new([a[i], a[i + 1], b[i + 1], b[i]])
    S.bm.faces.new([a[-1], a[0], b[0], b[-1]])
    S.tag(a + b, CC)
    # front: dark interior skin, steel door leaves parked at the sides, headwall band
    front = hx + sgn * length / 2
    box(S, DARK, (back + sgn * 1.4, rise / 2, hz), (0.2, rise - 1, span - 3))
    for sz in (-1, 1):
        box(S, STEEL, (front - sgn * 0.6, 4.5, hz + sz * (span / 2 - 2.2)), (0.5, 9.0, 4.0))
    box(S, CCD, (front + sgn * 0.3, rise + 0.6, hz), (0.8, 1.6, span + 2 * thick))
    box(S, HAZ, (front + sgn * 0.45, 0.6, hz - span / 2 + 0.5), (0.5, 1.2, 0.9))
    box(S, HAZ, (front + sgn * 0.45, 0.6, hz + span / 2 - 0.5), (0.5, 1.2, 0.9))
    text(S, WHITE, f"HAS {AF.HAS.index((hx, hz, yawd)) + 1}", 2.2, (front + sgn * 0.75, rise + 0.6, hz),
         K.R_LEFT if sgn > 0 else K.R_RIGHT, 0.02)

# ---- blast walls (T-walls) ----------------------------------------------------------------------------------------------------
def twall_line(x0, z0, x1, z1):
    L = math.hypot(x1 - x0, z1 - z0)
    n = int(L / 1.65)
    ux, uz = (x1 - x0) / L, (z1 - z0) / L
    ang = math.degrees(math.atan2(ux, uz))
    for i in range(n):
        cx, cz = x0 + ux * (i + 0.5) * 1.65, z0 + uz * (i + 0.5) * 1.65
        rot = K.yaw(ang)
        box(S, CC, (cx, 2.6, cz), (0.32, 4.6, 1.6), rot=rot)
        box(S, CC, (cx, 0.3, cz), (1.6, 0.6, 1.6), rot=rot)


twall_line(-122, 196, -122, 274)
twall_line(-96, 352, -150, 352)
twall_line(122, 360, 122, 395)
twall_line(122, 445, 122, 482)
twall_line(126, 165, 196, 165)
twall_line(-140, 120, -100, 120)

# ---- control tower + operations block -----------------------------------------------------------------------------------------
TX, TZ = 190.0, 95.0
box(S, CC, (TX, 11.0, TZ), (7.0, 22.0, 7.0))
for k in range(6):
    box(S, WINDOW if k % 2 else GLASS, (TX - 3.52, 3.0 + k * 3.2, TZ), (0.05, 1.0, 1.4))
box(S, CCD, (TX, 22.3, TZ), (11.5, 0.6, 11.5))
box(S, GLASS, (TX, 24.4, TZ), (10.2, 3.6, 10.2))
for dx in (-5.1, 0, 5.1):
    for dz in (-5.1, 5.1):
        box(S, STEEL, (TX + dx, 24.4, TZ + dz), (0.25, 3.6, 0.25))
        box(S, STEEL, (TX + dz, 24.4, TZ + dx), (0.25, 3.6, 0.25))
box(S, CCD, (TX, 26.5, TZ), (11.8, 0.6, 11.8))
box(S, STEEL, (TX, 22.65, TZ), (13.0, 0.1, 13.0))
for sxx in (-6.45, 6.45):
    beam(S, STEEL, (TX + sxx, 23.7, TZ - 6.45), (TX + sxx, 23.7, TZ + 6.45), 0.06, 0.06)
    beam(S, STEEL, (TX - 6.45, 23.7, TZ + sxx), (TX + 6.45, 23.7, TZ + sxx), 0.06, 0.06)
sphere(S, RADOME, (TX + 2.5, 28.6, TZ + 2.5), 1.6, hemi=True)
cyl(S, STEEL, (TX + 2.5, 26.8, TZ + 2.5), (TX + 2.5, 28.6, TZ + 2.5), 0.4, seg=10)
for i, (ax, az) in enumerate(((-3.5, -3.5), (-3.5, 3.0), (3.5, -3.5))):
    cyl(S, STEEL, (TX + ax, 26.8, TZ + az), (TX + ax, 31.5 + i * 1.5, TZ + az), 0.06, seg=6)
box(S, CC, (TX + 16.0, 4.0, TZ + 22.0), (40.0, 8.0, 13.0))
box(S, CCD, (TX + 16.0, 8.15, TZ + 22.0), (40.6, 0.3, 13.6))
for k in range(9):
    box(S, WINDOW if k % 3 else GLASS, (TX - 2.0 + k * 4.2, 5.6, TZ + 15.45), (2.6, 1.3, 0.05))
    box(S, GLASS, (TX - 2.0 + k * 4.2, 2.2, TZ + 15.45), (2.6, 1.3, 0.05))
for k in range(4):
    box(S, DARK, (TX + 6 + k * 7, 8.9, TZ + 24), (2.2, 1.2, 1.6))

# ---- radomes and cliff-top installations ---------------------------------------------------------------------------------------
cyl(S, CC, (238, 0, 40), (238, 6.0, 40), 6.2, seg=24)
sphere(S, RADOME, (238, 7.2, 40), 7.6, seg=24, rings=14)
for (x_, z_, r_) in ((70.0, -150.0, 8.0),):
    hz_ = float(tf.height(x_, z_))
    cyl(S, CC, (x_, hz_ - 2, z_), (x_, hz_ + 5, z_), r_ * 0.85, seg=24)
    sphere(S, RADOME, (x_, hz_ + 6.0, z_), r_, seg=24, rings=14)
    box(S, CC, (x_ + 12, hz_ + 2.0, z_ + 3), (8, 6, 6))
mx, mz = 112.0, -185.0
mh = float(tf.height(mx, mz))
for (ox, oz) in ((-1.2, -1.2), (1.2, -1.2), (1.2, 1.2), (-1.2, 1.2)):
    cyl(S, STEEL, (mx + ox, mh - 2, mz + oz), (mx + ox * 0.3, mh + 42, mz + oz * 0.3), 0.12, seg=6)
for k in range(14):
    y0, y1 = mh + k * 3.0, mh + (k + 1) * 3.0
    f0, f1 = 1 - (y0 - mh) / 44 * 0.7, 1 - (y1 - mh) / 44 * 0.7
    beam(S, STEEL, (mx - 1.2 * f0, y0, mz - 1.2 * f0), (mx + 1.2 * f1, y1, mz - 1.2 * f1), 0.06, 0.06)
    beam(S, STEEL, (mx + 1.2 * f0, y0, mz + 1.2 * f0), (mx - 1.2 * f1, y1, mz + 1.2 * f1), 0.06, 0.06)
for k in range(3):
    box(S, WHITE, (mx + 0.6, mh + 30 + k * 4, mz), (0.2, 1.4, 0.9))
sphere(S, RADOME, (mx - 0.5, mh + 26, mz + 0.6), 1.1, seg=12, rings=8)
box(S, CC, (mx - 8, mh + 2.0, mz + 4), (6, 5, 5))

# ---- floodlight masts ------------------------------------------------------------------------------------------------------------
for (fx, fz) in ((-62, 125), (-62, 335), (62, 250), (112, 125), (-205, 235), (205, 300), (62, 520), (-62, 470)):
    cyl(S, STEEL, (fx, 0, fz), (fx, 26, fz), 0.38, 0.22, seg=10)
    box(S, CC, (fx, 0.4, fz), (1.6, 0.8, 1.6))
    head = K.yaw(math.degrees(math.atan2(-fx, 300 - fz)))
    box(S, STEEL, (fx, 26.4, fz), (3.2, 1.2, 0.5), rot=head)
    box(S, FLOODHEAD, (fx, 26.4, fz), (2.9, 0.95, 0.52), rot=head)

# ---- sheds and small buildings -----------------------------------------------------------------------------------------------------
for (bx, bz, w, d, h) in ((-212, 108, 30, 16, 8), (-238, 165, 14, 10, 5), (178, 228, 24, 18, 9), (-200, 40, 18, 12, 6)):
    box(S, WALL, (bx, h / 2, bz), (w, h, d))
    box(S, ROOF, (bx, h + 0.25, bz), (w + 1.0, 0.5, d + 1.0))
    box(S, DARK, (bx + w / 2 + 0.03, h * 0.35, bz), (0.06, h * 0.7, d * 0.45))
    for k in range(int(w // 6)):
        box(S, WINDOW if (k + int(bx)) % 2 else GLASS, (bx - w / 2 + 3 + k * 6, h * 0.65, bz + d / 2 + 0.03), (2.2, 1.0, 0.05))

# ---- vehicles, carts, cones, crew ---------------------------------------------------------------------------------------------------
def wheels(cx, cz, rot_deg, length, width, r=0.5, n=2):
    c, s = math.cos(math.radians(rot_deg)), math.sin(math.radians(rot_deg))
    for i in range(n):
        along = -length / 2 + 0.9 + i * (length - 1.8) / max(n - 1, 1)
        for side in (-1, 1):
            lx, lz = side * width / 2, along
            x_, z_ = cx + lx * c + lz * s, cz - lx * s + lz * c
            a = (x_ - c * 0.18, r, z_ + s * 0.18)
            b = (x_ + c * 0.18, r, z_ - s * 0.18)
            cyl(S, TIRE, a, b, r, seg=10)


def place(cx, cz, rot_deg, parts):
    rot = K.yaw(rot_deg)
    c, s = math.cos(math.radians(rot_deg)), math.sin(math.radians(rot_deg))
    for mat, (lx, ly, lz), size in parts:
        box(S, mat, (cx + lx * c + lz * s, ly, cz - lx * s + lz * c), size, rot=rot)


def fuel_truck(cx, cz, rot):
    place(cx, cz, rot, [(DARK, (0, 1.0, 0), (2.4, 0.5, 9.6)), (WHITE, (0, 2.0, 3.6), (2.4, 2.0, 2.2)),
                        (GLASS, (0, 2.4, 4.72), (2.1, 0.8, 0.05)), (DARK, (0, 1.55, -4.6), (2.3, 0.6, 0.3))])
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    a = (cx + (-4.0) * s, 2.5, cz + (-4.0) * c)
    b = (cx + (2.2) * s, 2.5, cz + (2.2) * c)
    cyl(S, WHITE, a, b, 1.25, seg=16)
    wheels(cx, cz, rot, 9.0, 2.3, 0.55, 3)


def tug(cx, cz, rot):
    place(cx, cz, rot, [(YELLOW, (0, 0.9, 0), (2.0, 0.8, 3.6)), (YELLOW, (0, 1.6, -0.7), (1.6, 0.6, 1.2)),
                        (DARK, (0, 1.6, 0.7), (0.5, 0.5, 0.5)), (STEEL, (0, 2.3, -0.7), (1.5, 0.08, 1.3))])
    wheels(cx, cz, rot, 3.2, 1.9, 0.45, 2)


def cart(cx, cz, rot, mat=WHITE):
    place(cx, cz, rot, [(mat, (0, 1.0, 0), (1.6, 1.3, 2.4)), (DARK, (0, 0.35, 0), (1.5, 0.3, 2.3)),
                        (DARK, (0, 1.0, 1.25), (1.2, 0.8, 0.05))])
    wheels(cx, cz, rot, 2.2, 1.5, 0.3, 2)


def cone(x, z):
    cyl(S, ORANGE, (x, 0.0, z), (x, 0.75, z), 0.2, 0.03, seg=8)
    box(S, ORANGE, (x, 0.02, z), (0.45, 0.04, 0.45))


def person(x, z, rot, vest=True):
    place(x, z, rot, [(OLIVE, (-0.12, 0.45, 0), (0.16, 0.9, 0.2)), (OLIVE, (0.12, 0.45, 0), (0.16, 0.9, 0.2)),
                      (HIVIS if vest else OLIVE, (0, 1.22, 0), (0.48, 0.66, 0.28)),
                      (OLIVE, (-0.32, 1.2, 0), (0.12, 0.6, 0.14)), (OLIVE, (0.32, 1.2, 0), (0.12, 0.6, 0.14))])
    sphere(S, SKIN, (x, 1.7, z), 0.12, seg=8, rings=6)


fuel_truck(-92, 214, 90)
fuel_truck(108, 305, 0)
for (x_, z_, r_) in ((-74, 150, 90), (42, 148, 30), (114, 448, 180), (-118, 334, 0), (150, 150, -60)):
    tug(x_, z_, r_)
for (x_, z_, r_, m_) in ((-112, 168, 0, WHITE), (-110, 318, 0, WHITE), (110, 428, 0, WHITE), (70, 118, 90, YELLOW),
                         (-50, 92, 45, WHITE), (165, 182, 20, WHITE)):
    cart(x_, z_, r_, m_)
for (x_, z_) in ((-118, 150), (-118, 172), (-118, 300), (-118, 322), (118, 410), (118, 432), (-52, 80), (-68, 80),
                 (52, 80), (68, 80)):
    cone(x_, z_)
for (x_, z_, r_) in ((-108, 155, 80), (-104, 165, 200), (-106, 306, 100), (104, 420, 260), (100, 412, 300),
                     (-64, 140, 170), (58, 142, 10), (120, 176, 230), (-30, 40, 120), (26, 36, 300)):
    person(x_, z_, r_)

# ---- edge lights on the taxiways and islands -------------------------------------------------------------------------------------
lights = []
for r in (AF.TWY_R, AF.TWY_L):
    z_ = r[2] + 10
    while z_ < r[3]:
        lights += [(r[0] - 1.5, z_), (r[1] + 1.5, z_)]
        z_ += 30
for c in AF.CONNECT:
    x_ = c[0] + 6
    while x_ < c[1] - 4:
        lights += [(x_, c[2] - 1.5), (x_, c[3] + 1.5)]
        x_ += 25
for (lx, lz) in lights:
    cyl(S, DARK, (lx, 0, lz), (lx, 0.32, lz), 0.07, seg=6)
    cyl(S, EDGE, (lx, 0.32, lz), (lx, 0.46, lz), 0.1, seg=8)

# ---- ground ------------------------------------------------------------------------------------------------------------------------
root = K.make_root("Airbase", "airbase")
gm = bpy.data.materials.new("airfield_ground")
gm.use_nodes = True
gn = gm.node_tree.nodes
gl = gm.node_tree.links
gb = gn["Principled BSDF"]
ia = gn.new("ShaderNodeTexImage")
ia.image = bpy.data.images.load(str(Path(args.tex) / "airfield_albedo.png"))
uv0 = gn.new("ShaderNodeUVMap")
uv0.uv_map = "UVMap"
gl.new(uv0.outputs["UV"], ia.inputs["Vector"])
gl.new(ia.outputs["Color"], gb.inputs["Base Color"])
io = gn.new("ShaderNodeTexImage")
io.image = bpy.data.images.load(str(Path(args.tex) / "airfield_orm.png"))
io.image.colorspace_settings.name = "Non-Color"
gl.new(uv0.outputs["UV"], io.inputs["Vector"])
sp = gn.new("ShaderNodeSeparateColor")
gl.new(io.outputs["Color"], sp.inputs["Color"])
gl.new(sp.outputs["Green"], gb.inputs["Roughness"])
gl.new(sp.outputs["Blue"], gb.inputs["Metallic"])
inn = gn.new("ShaderNodeTexImage")
inn.image = bpy.data.images.load(str(Path(args.tex) / "concrete_normal.png"))
inn.image.colorspace_settings.name = "Non-Color"
uv1 = gn.new("ShaderNodeUVMap")
uv1.uv_map = "UVDetail"
gl.new(uv1.outputs["UV"], inn.inputs["Vector"])
nmap = gn.new("ShaderNodeNormalMap")
nmap.uv_map = "UVDetail"
nmap.inputs["Strength"].default_value = 0.6
gl.new(inn.outputs["Color"], nmap.inputs["Color"])
gl.new(nmap.outputs["Normal"], gb.inputs["Normal"])

gbm = bmesh.new()
NX, NZ = 60, 77
vs = [[gbm.verts.new(V(AF.X0 + i * (AF.X1 - AF.X0) / NX, 0.03, AF.Z0 + j * (AF.Z1 - AF.Z0) / NZ))
       for i in range(NX + 1)] for j in range(NZ + 1)]
for j in range(NZ):
    for i in range(NX):
        gbm.faces.new([vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i]])
bmesh.ops.recalc_face_normals(gbm, faces=gbm.faces)
gme = bpy.data.meshes.new("AirfieldGround")
gbm.to_mesh(gme)
gbm.free()
gme.materials.append(gm)
u0 = gme.uv_layers.new(name="UVMap")
u1 = gme.uv_layers.new(name="UVDetail")
for loop in gme.loops:
    co = gme.vertices[loop.vertex_index].co
    x3, z3 = co.x, -co.y
    u0.data[loop.index].uv = ((x3 - AF.X0) / (AF.X1 - AF.X0), (z3 - AF.Z0) / (AF.Z1 - AF.Z0))
    u1.data[loop.index].uv = (x3 / 2.0, z3 / 2.0)
ground = bpy.data.objects.new("AirfieldGround", gme)
K.scene.collection.objects.link(ground)
ground.parent = root

# ---- jet slots (the app parks copies of the jet here) --------------------------------------------------------------------------------
for i, (x_, z_, yaw_) in enumerate(((-126, 160, 90), (-126, 310, 90), (126, 420, -90), (-60, 110, 0), (60, 110, 0))):
    e = bpy.data.objects.new(f"JetSlot_{i + 1}", None)
    K.scene.collection.objects.link(e)
    e.parent = root
    e.location = V(x_, 0, z_)
    e["cp_jet_slot"] = 1
    e["yaw"] = float(yaw_)

objs = [K.realize(S, root, dense={CC, CCD}, cut=3.0, bounds=(-60, 260))]
K.box_uvs(objs)
K.bake_vertex_ao(objs, distance=4.0, samples=24, skip={WINDOW, EDGE, FLOODHEAD, GLASS}, floor_size=1600)
slots = [o for o in K.scene.objects if o.name.startswith("JetSlot_")]
tris, kb = K.export(args.out, root, objs + [ground] + slots)
print(f"RESULT model=airbase tris={tris} size_kb={kb} out={args.out}")
