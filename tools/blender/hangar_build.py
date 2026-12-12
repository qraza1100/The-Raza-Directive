"""Build the textured hangar for the Cinematic Portfolio, authored in the scene's own coordinates.

    blender --background --factory-startup --python-exit-code 1 --python hangar_build.py -- \
        [--tex build/tex] [--out build/hangar-01.glb] [--preview build/preview]

Run textures.py first. The model matches wwwroot/js/world/config.js (HANGAR 44 x 40 m, eaves 19 m, mouth at z = +10,
back at z = -30) and hangar.js (lamp and spot positions), so the app places it as-is (root extras: cp_native).
DoorL / DoorR are separate nodes centred on their closed positions (x = -11 / +11) for setDoors() to slide.
Tiled PBR materials on world-scale box UVs; ambient occlusion and grime are baked into vertex colours (COLOR_0).
"""

import argparse
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).parent
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--tex", default=str(HERE / "build" / "tex"))
ap.add_argument("--out", default=str(HERE / "build" / "hangar-01.glb"))
ap.add_argument("--preview", default="")
ap.add_argument("--labels", default=str(HERE / "labels" / "labels.json"))
args = ap.parse_args(argv)
T = Path(args.tex)
LABELS = json.loads(Path(args.labels).read_text(encoding="utf-8"))["hangar"]

# ---- scene contract (keep in step with config.js / hangar.js / lighting.js) --------------------------------------
W, H, BACK, MOUTH = 44.0, 19.0, -30.0, 10.0
RIDGE = 23.0
DOOR_H = H - 0.5
LAMPS = [(-12, -8), (0, -8), (12, -8), (-8, 2), (8, 2)]   # hangar.js lampPos, spheres at y = H - 2.2
SPOTS = [(-13, -6), (0, -6), (13, -6)]                    # lighting.js spots at y = H - 1.5
FRAMES_Z = [-26, -18, -10, -2, 6]


def V(x, y, z):
    """three.js coordinates (y up, +z toward the mouth) -> Blender (z up); the glTF exporter maps them back."""
    return Vector((x, -z, y))


def roof_y(x):
    """Height of the roof's centre plane above x (pitched: eaves 19 m at x = +-22, ridge 23 m)."""
    return RIDGE - (RIDGE - H) * abs(x) / (W / 2)


# ---- materials -------------------------------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
TILE = {}


def lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def tex_mat(name, set_name, tile):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    bsdf = nodes.get("Principled BSDF")

    def img(fname, color):
        n = nodes.new("ShaderNodeTexImage")
        n.image = bpy.data.images.load(str(T / fname))
        n.image.colorspace_settings.name = "sRGB" if color else "Non-Color"
        return n

    a = img(f"{set_name}_albedo.png", True)
    links.new(a.outputs["Color"], bsdf.inputs["Base Color"])
    o = img(f"{set_name}_orm.png", False)
    sep = nodes.new("ShaderNodeSeparateColor")
    links.new(o.outputs["Color"], sep.inputs["Color"])
    links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    nimg = img(f"{set_name}_normal.png", False)
    nm = nodes.new("ShaderNodeNormalMap")
    links.new(nimg.outputs["Color"], nm.inputs["Color"])
    links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    TILE[name] = tile
    return name


def flat_mat(name, rgb, rough=0.6, metal=0.0, emit=None, strength=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*[lin(c) for c in rgb], 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*[lin(c) for c in emit], 1)
        b.inputs["Emission Strength"].default_value = strength
    TILE[name] = 1.0
    return name


WALL = tex_mat("hangar_wall", "wall", 2.0)
ROOF = tex_mat("hangar_roof", "roof", 2.0)
DOOR = tex_mat("hangar_door", "door", 2.0)
STEEL = tex_mat("hangar_steel", "steel", 1.0)
CONC = tex_mat("hangar_concrete", "concrete", 2.0)
HAZ = tex_mat("hangar_hazard", "hazard", 1.0)
SIGN = flat_mat("hangar_sign", (214, 208, 192), 0.7)
RED = flat_mat("hangar_red", (150, 28, 22), 0.45)
YEL = flat_mat("hangar_pipe_yellow", (196, 150, 30), 0.5)
ENAMEL = flat_mat("hangar_enamel", (36, 42, 46), 0.4, 0.3)
CLERE = flat_mat("hangar_clerestory", (70, 86, 98), 0.3, 0.0, emit=(40, 62, 84), strength=0.6)
WINDOW = flat_mat("hangar_window", (40, 36, 30), 0.2, 0.0, emit=(255, 186, 120), strength=0.55)  # 2.2 bloomed out in the app

# ---- geometry helpers: everything goes into a few bmesh groups --------------------------------------------------


class Group:
    def __init__(self, name):
        self.name, self.bm, self.mats = name, bmesh.new(), []

    def tag(self, verts, mat, smooth=False):
        if mat not in self.mats:
            self.mats.append(mat)
        i = self.mats.index(mat)
        for f in {f for v in verts for f in v.link_faces}:
            f.material_index = i
            f.smooth = smooth


def box(g, mat, c, s, rot=None, origin=None):
    """Axis box at three.js centre c with three.js size s = (x, height, depth)."""
    o = origin or Vector((0, 0, 0))
    M = Matrix.Translation(V(*c) - o) @ (rot or Matrix.Identity(4)) @ Matrix.Diagonal((s[0], s[2], s[1], 1))
    g.tag(bmesh.ops.create_cube(g.bm, size=1.0, matrix=M)["verts"], mat)


def beam(g, mat, p0, p1, w, h):
    """Box member between two three.js points; w across (out of the frame plane), h in the plane."""
    a, b = V(*p0), V(*p1)
    d = b - a
    q = Vector((1, 0, 0)).rotation_difference(d.normalized())
    M = Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((d.length, w, h, 1))
    g.tag(bmesh.ops.create_cube(g.bm, size=1.0, matrix=M)["verts"], mat)


def cyl(g, mat, p0, p1, r, r2=None, seg=12):
    a, b = V(*p0), V(*p1)
    d = b - a
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    M = Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4()
    verts = bmesh.ops.create_cone(g.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r,
                                  radius2=r if r2 is None else r2, depth=d.length, matrix=M)["verts"]
    g.tag(verts, mat, smooth=True)
    for f in {f for v in verts for f in v.link_faces}:
        if len(f.verts) > 4:
            f.smooth = False                     # flat caps


def ibeam(g, mat, x, z, y0, y1, depth=0.6, flange=0.42, tf=0.05, tw=0.035, along_x=True):
    """Vertical I-beam: web in the frame plane (depth along x) unless along_x is False (depth along z)."""
    yc, L = (y0 + y1) / 2, y1 - y0
    if along_x:
        box(g, mat, (x, yc, z), (depth - 2 * tf, L, tw))
        box(g, mat, (x + (depth - tf) / 2, yc, z), (tf, L, flange))
        box(g, mat, (x - (depth - tf) / 2, yc, z), (tf, L, flange))
    else:
        box(g, mat, (x, yc, z), (tw, L, depth - 2 * tf))
        box(g, mat, (x, yc, z + (depth - tf) / 2), (flange, L, tf))
        box(g, mat, (x, yc, z - (depth - tf) / 2), (flange, L, tf))


def prism(g, mat, pts_xy, z0, z1):
    """Polygon in a three.js x-y plane, extruded from z0 to z1."""
    front = [g.bm.verts.new(V(x, y, z1)) for x, y in pts_xy]
    back = [g.bm.verts.new(V(x, y, z0)) for x, y in pts_xy]
    g.bm.faces.new(front)
    g.bm.faces.new(list(reversed(back)))
    n = len(pts_xy)
    for i in range(n):
        j = (i + 1) % n
        g.bm.faces.new([front[i], back[i], back[j], front[j]])
    g.tag(front + back, mat)


def slab(g, mat, x0, x1, z0, z1, t):
    """Roof slab following roof_y between x0 and x1 (one pitch), thickness t."""
    corners = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
    bot = [g.bm.verts.new(V(x, roof_y(x) - t / 2, z)) for x, z in corners]
    top = [g.bm.verts.new(V(x, roof_y(x) + t / 2, z)) for x, z in corners]
    g.bm.faces.new(bot)
    g.bm.faces.new(list(reversed(top)))
    for i in range(4):
        j = (i + 1) % 4
        g.bm.faces.new([bot[i], bot[j], top[j], top[i]])
    g.tag(bot + top, mat)


R_BACK = Matrix.Rotation(math.radians(90), 4, "X")                      # text faces three +z (toward the mouth)
R_LEFT = Matrix.Rotation(math.radians(90), 4, "Z") @ R_BACK               # faces +x (left wall, inside)
R_RIGHT = Matrix.Rotation(math.radians(-90), 4, "Z") @ R_BACK             # faces -x (right wall, inside)


def text(g, mat, body, size, pos, rot, depth=0.02, origin=None):
    cu = bpy.data.curves.new("txt", type="FONT")
    cu.body, cu.size, cu.extrude = body, size, depth
    cu.align_x, cu.align_y, cu.resolution_u = "CENTER", "CENTER", 3
    ob = bpy.data.objects.new("txt", cu)
    scene.collection.objects.link(ob)
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    o = origin or Vector((0, 0, 0))
    M = Matrix.Translation(V(*pos) - o) @ rot
    vs = [g.bm.verts.new(M @ v.co) for v in me.vertices]
    for p in me.polygons:
        try:
            g.bm.faces.new([vs[i] for i in p.vertices])
        except ValueError:
            pass
    g.tag(vs, mat)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)


# ---- the shell ---------------------------------------------------------------------------------------------------
S = Group("HangarShell")
X2 = W / 2
ZC, ZD = (BACK + MOUTH) / 2, MOUTH - BACK

# concrete plinth (upstand) on three sides
for sx in (-1, 1):
    box(S, CONC, (sx * X2, 0.45, ZC), (0.5, 0.9, ZD + 0.5))
box(S, CONC, (0, 0.45, BACK), (W + 0.5, 0.9, 0.5))

# side walls: cladding, clerestory band, cladding
for sx in (-1, 1):
    box(S, WALL, (sx * X2, (0.9 + 14.5) / 2, ZC), (0.3, 13.6, ZD))
    box(S, CLERE, (sx * X2, 15.5, ZC), (0.22, 2.0, ZD))
    box(S, WALL, (sx * X2, 17.75, ZC), (0.3, 2.5, ZD))
# back wall with its gable
prism(S, WALL, [(-X2, 0.9), (X2, 0.9), (X2, H), (0, RIDGE), (-X2, H)], BACK - 0.15, BACK + 0.15)
# front: door header (also the door track girder, out to the door pockets), gable above it
box(S, STEEL, (0, 19.5, MOUTH + 0.2), (2 * W + 0.6, 2.0, 0.8))
box(S, ENAMEL, (0, DOOR_H - 0.06, MOUTH + 0.2), (2 * W, 0.12, 0.3))           # top guide rail
gx = X2 * (RIDGE - 20.5) / (RIDGE - H)
prism(S, WALL, [(-gx, 20.5), (gx, 20.5), (0, RIDGE)], MOUTH - 0.15, MOUTH + 0.15)
box(S, STEEL, (0, 0.06, MOUTH), (2 * W, 0.12, 0.3))                              # floor track
for sx in (-1, 1):                                                               # jambs (behind the door plane)
    ibeam(S, STEEL, sx * (X2 + 0.4), MOUTH - 0.7, 0, DOOR_H, along_x=False)
    box(S, HAZ, (sx * (X2 + 0.4), 0.75, MOUTH - 0.7), (0.55, 1.5, 0.7))
    ibeam(S, STEEL, sx * (W + 0.3), MOUTH, 0, DOOR_H)                            # door-pocket end posts
    box(S, HAZ, (sx * (W + 0.3), 0.75, MOUTH), (0.75, 1.5, 0.55))
    box(S, CONC, (sx * (W + 0.3), 0.15, MOUTH), (1.2, 0.3, 1.2))
    for k in range(3):                                                           # pocket wind bracing
        y = 3 + k * 5.5
        beam(S, STEEL, (sx * (X2 + 0.4), y, MOUTH - 0.4), (sx * (W + 0.3), y + 2.5, MOUTH - 0.4), 0.12, 0.12)

# portal frames: I-beam columns + a lattice roof truss
TOP_OFF = 0.575                  # roof centre plane -> truss top-chord centre (slab + purlin depth)
BOT_Y = 16.9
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
            if x < -0.01:     # diagonals rise toward the ridge on both halves (Pratt)
                beam(S, STEEL, (x, tops[i], z), (xs[i + 1], BOT_Y, z), 0.11, 0.11)
            else:
                beam(S, STEEL, (x, BOT_Y, z), (xs[i + 1], tops[i + 1], z), 0.11, 0.11)

# purlins and the roof
for k in range(-5, 6):
    x = k * 4.0
    y = roof_y(x) - 0.125 - 0.15
    beam(S, STEEL, (x, y, BACK - 0.3), (x, y, MOUTH + 0.6), 0.12, 0.3)
slab(S, ROOF, -X2 - 0.5, 0, BACK - 0.5, MOUTH + 0.8, 0.25)
slab(S, ROOF, 0, X2 + 0.5, BACK - 0.5, MOUTH + 0.8, 0.25)
box(S, STEEL, (0, RIDGE + 0.2, ZC + 0.15), (1.0, 0.18, ZD + 1.3))              # ridge cap

# services: cable trays, pipes, electrical boxes, extinguishers
for sx in (-1, 1):
    box(S, STEEL, (sx * (X2 - 0.6), 6.5, ZC), (0.45, 0.12, ZD - 0.4))
cyl(S, RED, (-X2 + 0.3, 4.0, BACK + 0.45), (X2 - 0.3, 4.0, BACK + 0.45), 0.09)
cyl(S, YEL, (-X2 + 0.3, 4.45, BACK + 0.4), (X2 - 0.3, 4.45, BACK + 0.4), 0.06)
for x in (-X2 + 0.5, X2 - 0.5):
    cyl(S, ENAMEL, (x, 0.9, BACK + 0.45), (x, H - 0.3, BACK + 0.45), 0.1)        # downpipes
for sx, z in ((-1, -20), (-1, -4), (1, -12), (1, 0)):
    x = sx * (X2 - 0.3)
    box(S, ENAMEL, (x, 1.9, z), (0.3, 1.4, 1.0))
    box(S, HAZ, (x - sx * 0.16, 2.75, z), (0.02, 0.12, 1.0))
    cyl(S, STEEL, (x, 2.6, z + 0.3), (x, 6.45, z + 0.3), 0.04, seg=8)
for sx, z in ((-1, -18), (1, -2)):
    x = sx * (X2 - 0.5 - 0.42)
    box(S, RED, (x, 2.15, z), (0.25, 0.9, 0.55))
    box(S, RED, (x, 3.05, z), (0.04, 0.4, 0.75))
    text(S, SIGN, LABELS["extinguisher"], 0.3, (x - sx * 0.035, 3.05, z), R_RIGHT if sx > 0 else R_LEFT, 0.01)

# office block in the back-left corner (clear of the hotspot panels)
OX0, OX1, OZ0, OZ1 = -X2 + 0.4, -13.6, BACK + 0.3, -23.7
ocx, ocz, ow, od = (OX0 + OX1) / 2, (OZ0 + OZ1) / 2, OX1 - OX0, OZ1 - OZ0
box(S, CONC, (ocx, 1.6, ocz), (ow, 3.2, od))
box(S, WALL, (ocx, 4.8, ocz), (ow, 3.2, od))
box(S, STEEL, (ocx, 3.2, ocz), (ow + 0.1, 0.15, od + 0.1))
box(S, STEEL, (ocx, 6.45, ocz), (ow + 0.1, 0.12, od + 0.1))
box(S, WINDOW, (ocx + 1.4, 1.9, OZ1 + 0.02), (3.6, 1.2, 0.06))
box(S, WINDOW, (ocx, 5.0, OZ1 + 0.02), (ow - 1.4, 1.3, 0.06))
box(S, WINDOW, (OX1 + 0.02, 5.0, ocz), (0.06, 1.3, od - 1.4))
box(S, ENAMEL, (OX0 + 1.3, 1.1, OZ1 + 0.03), (1.0, 2.2, 0.08))
for x in [OX0 + 0.1 + i * (ow - 0.2) / 5 for i in range(6)]:                     # deck railing
    beam(S, YEL, (x, 6.5, OZ1 - 0.1), (x, 7.5, OZ1 - 0.1), 0.06, 0.06)
beam(S, YEL, (OX0 + 0.1, 7.5, OZ1 - 0.1), (OX1 - 0.1, 7.5, OZ1 - 0.1), 0.07, 0.07)
beam(S, YEL, (OX0 + 0.1, 7.0, OZ1 - 0.1), (OX1 - 0.1, 7.0, OZ1 - 0.1), 0.05, 0.05)
for z in [OZ0 + 0.1 + i * (od - 0.2) / 3 for i in range(4)]:
    beam(S, YEL, (OX1 - 0.1, 6.5, z), (OX1 - 0.1, 7.5, z), 0.06, 0.06)
beam(S, YEL, (OX1 - 0.1, 7.5, OZ0 + 0.1), (OX1 - 0.1, 7.5, OZ1 - 0.1), 0.07, 0.07)

# light fittings over the app's lamps and spots
for x, z in LAMPS:
    cyl(S, ENAMEL, (x, H - 2.2 + 0.2, z), (x, H - 2.2 + 0.8, z), 0.8, 0.25, seg=16)
    cyl(S, STEEL, (x, H - 2.2 + 0.8, z), (x, roof_y(x) - 0.3, z), 0.03, seg=6)
for x, z in SPOTS:
    box(S, ENAMEL, (x, H - 1.5 + 0.4, z), (0.6, 0.4, 0.6))
    cyl(S, STEEL, (x, H - 1.5 + 0.6, z), (x, roof_y(x) - 0.3, z), 0.03, seg=6)

# paint: safety band on the back wall, signage
box(S, HAZ, (0, 1.15, BACK + 0.17), (W - 1.2, 0.5, 0.04))
text(S, SIGN, LABELS["back_wall"], 2.6, (0, 12.5, BACK + 0.15 + 0.035), R_BACK, 0.03)
text(S, SIGN, LABELS["left_wall"], 0.9, (-X2 + 0.15 + 0.025, 9.5, -14), R_LEFT, 0.02)
text(S, SIGN, LABELS["right_wall"], 0.9, (X2 - 0.15 - 0.025, 9.5, -14), R_RIGHT, 0.02)
text(S, SIGN, LABELS["right_wall_low"], 0.45, (X2 - 0.15 - 0.025, 2.6, 5), R_RIGHT, 0.015)

# ---- sliding doors (separate nodes, origin at the closed centre) --------------------------------------------------
DOORS = []
for name, sx, num in (("DoorL", -1, "1"), ("DoorR", 1, "2")):
    g = Group(name)
    c = (sx * W / 4, DOOR_H / 2, MOUTH)
    o = V(*c)
    box(g, DOOR, c, (W / 2, DOOR_H, 0.36), origin=o)
    for k in range(1, 6):
        box(g, STEEL, (c[0], k * DOOR_H / 6, MOUTH - 0.05), (W / 2, 0.22, 0.46), origin=o)
    box(g, STEEL, (c[0], 0.2, MOUTH), (W / 2, 0.4, 0.5), origin=o)
    box(g, HAZ, (c[0] - sx * (W / 4 - 0.4), DOOR_H / 2, MOUTH), (0.8, DOOR_H, 0.42), origin=o)
    text(g, SIGN, num, 4.5, (c[0] - sx * 4.5, 9.0, MOUTH + 0.18 + 0.03), R_BACK, 0.03, origin=o)
    DOORS.append((g, o))

# ---- groups -> objects, UVs, vertex colour AO ----------------------------------------------------------------------
root = bpy.data.objects.new("Hangar01", None)
scene.collection.objects.link(root)
root["cp_native"] = 1
root["cp_model"] = "hangar-01"

DENSE = {WALL, ROOF, DOOR, CONC}


def realize(g, location=None):
    bmesh.ops.recalc_face_normals(g.bm, faces=g.bm.faces)
    # densify big flat surfaces so the baked AO has vertices to land on (~1.5 m)
    dense = [f for f in g.bm.faces if g.mats[f.material_index] in DENSE]
    lo = Vector((-46, -12, -1)) - (location or Vector())
    for axis in range(3):
        for k in range(70):
            co = Vector((0, 0, 0))
            co[axis] = lo[axis] + k * 1.5
            if co[axis] > 46:
                break
            geom = list({e for f in dense if f.is_valid for e in f.edges}) + [f for f in dense if f.is_valid]
            res = bmesh.ops.bisect_plane(g.bm, geom=geom, plane_co=co,
                                         plane_no=Vector([1.0 if i == axis else 0.0 for i in range(3)]))
            dense = [f for f in g.bm.faces if g.mats[f.material_index] in DENSE]
    me = bpy.data.meshes.new(g.name)
    g.bm.to_mesh(me)
    g.bm.free()
    for m in g.mats:
        me.materials.append(bpy.data.materials[m])
    ob = bpy.data.objects.new(g.name, me)
    scene.collection.objects.link(ob)
    ob.parent = root
    if location is not None:
        ob.location = location
    return ob


OBJS = [realize(S)] + [realize(g, o) for g, o in DOORS]
bpy.context.view_layer.update()

for ob in OBJS:
    me = ob.data
    uv = me.uv_layers.new(name="UVMap")
    mw = ob.matrix_world
    for poly in me.polygons:
        mat = ob.material_slots[poly.material_index].material.name
        tile = TILE[mat]
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            p = mw @ me.vertices[me.loops[li].vertex_index].co
            if ax == 0:
                u, v = p.y, p.z
            elif ax == 1:
                u, v = p.x, p.z
            else:
                u, v = (p.y, p.x) if mat == ROOF else (p.x, p.y)
            uv.data[li].uv = (u / tile, v / tile)
    col = me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
    me.color_attributes.active_color = col

# bake AO into the colour attributes (Cycles), with a temporary floor so walls darken where they meet it
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 48
world = bpy.data.worlds.new("bake")
scene.world = world
world.light_settings.distance = 4.0
bpy.ops.mesh.primitive_plane_add(size=140, location=(0, -10, 0))
floor = bpy.context.active_object
bpy.ops.object.select_all(action="DESELECT")
for ob in OBJS:
    ob.select_set(True)
bpy.context.view_layer.objects.active = OBJS[0]
scene.render.bake.target = "VERTEX_COLORS"
bpy.ops.object.bake(type="AO")
bpy.data.objects.remove(floor)


def hash_noise(p):
    """Cheap smooth-ish value noise from world position, ~0..1 (large-scale variation for the grime)."""
    s = math.sin(p.x * 0.37 + p.y * 0.21) * math.sin(p.y * 0.29 - p.z * 0.31) * math.sin(p.z * 0.43 + p.x * 0.17)
    return 0.5 + 0.5 * s


for ob in OBJS:
    me = ob.data
    col = me.color_attributes["Col"]
    mw = ob.matrix_world
    for poly in me.polygons:
        mat = ob.material_slots[poly.material_index].material.name
        for li in poly.loop_indices:
            p = mw @ me.vertices[me.loops[li].vertex_index].co
            ao = col.data[li].color[0]
            if mat in (WINDOW, CLERE, SIGN):
                ao = max(ao, 0.8)
            splash = 1 - 0.22 * (1 - min(1.0, p.z / 2.5))          # dirt splash low on walls
            c = (ao ** 0.85) * splash * (0.86 + 0.14 * hash_noise(p))
            col.data[li].color = (c, c, c, 1.0)

# ---- export --------------------------------------------------------------------------------------------------------
out = Path(args.out)
out.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action="DESELECT")
root.select_set(True)
for ob in OBJS:
    ob.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=str(out), export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
    export_image_format="WEBP", export_image_quality=82, export_extras=True, export_vertex_color="ACTIVE",
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
    export_draco_position_quantization=16, export_draco_texcoord_quantization=16)

tris = sum(sum(len(p.vertices) - 2 for p in ob.data.polygons) for ob in OBJS)
print(f"RESULT model=hangar-01 tris={tris} objects={len(OBJS)} materials={len(TILE)} "
      f"size_kb={out.stat().st_size // 1024} out={out}")

# ---- optional preview renders (EEVEE), vertex colour multiplied in for the look --------------------------------------
if args.preview:
    pv = Path(args.preview)
    pv.mkdir(parents=True, exist_ok=True)
    for m in bpy.data.materials:
        nt = m.node_tree
        b = nt.nodes.get("Principled BSDF")
        if not b:
            continue
        src = b.inputs["Base Color"].links[0].from_socket if b.inputs["Base Color"].is_linked else None
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
        mix.inputs[0].default_value = 1.0
        a_in = next(s for s in mix.inputs if s.name == "A" and s.type == "RGBA")
        b_in = next(s for s in mix.inputs if s.name == "B" and s.type == "RGBA")
        if src:
            nt.links.new(src, a_in)
        else:
            a_in.default_value = b.inputs["Base Color"].default_value
        va = nt.nodes.new("ShaderNodeVertexColor")
        va.layer_name = "Col"
        nt.links.new(va.outputs["Color"], b_in)
        nt.links.new(next(s for s in mix.outputs if s.name == "Result" and s.type == "RGBA"), b.inputs["Base Color"])

    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 32
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    scene.view_settings.view_transform = "AgX"
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.012, 0.018, 0.03, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 1.0
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.color = 2.5, (1.0, 0.75, 0.5)
    sun.rotation_euler = (math.radians(84), 0, math.radians(-150))
    scene.collection.objects.link(sun)
    for x, z in SPOTS:
        sp = bpy.data.objects.new("spot", bpy.data.lights.new("spot", "SPOT"))
        sp.data.energy, sp.data.color, sp.data.spot_size = 9000, (0.82, 0.88, 1.0), math.radians(60)
        sp.location = V(x, H - 1.5, z)
        scene.collection.objects.link(sp)
    for x, z in LAMPS:
        pl = bpy.data.objects.new("lamp", bpy.data.lights.new("lamp", "POINT"))
        pl.data.energy, pl.data.color = 2500, (1.0, 0.9, 0.75)
        pl.location = V(x, H - 2.2, z)
        scene.collection.objects.link(pl)
    bpy.ops.mesh.primitive_plane_add(size=300, location=(0, -10, 0))
    gnd = bpy.context.active_object
    gm = bpy.data.materials.new("ground")
    gm.use_nodes = True
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.03, 0.035, 0.04, 1)
    gnd.data.materials.append(gm)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam

    def shot(name, pos, look, lens=24, doors_open=False):
        for (g, o), ob in zip(DOORS, OBJS[1:]):
            ob.location = o + Vector((math.copysign(21.0, o.x), 0, 0)) if doors_open else o
        cam.location = V(*pos)
        cam.data.lens = lens
        d = V(*look) - cam.location
        cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(pv / f"{name}.png")
        bpy.ops.render.render(write_still=True)

    shot("exterior", (34, 7, 62), (0, 9, -8), 28)
    shot("interior", (12, 5.5, 8), (-6, 7, -26), 20, doors_open=True)
    shot("trusses", (2, 2.0, -21), (0, 17, -2), 18, doors_open=True)
    print(f"RESULT previews={pv}")
