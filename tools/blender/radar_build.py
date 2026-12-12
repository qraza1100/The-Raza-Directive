"""Build the textured vintage radar console for the Cinematic Portfolio, in the Radar group's local coordinates.

    blender --background --factory-startup --python-exit-code 1 --python radar_build.py -- \
        [--out build/radar-console.glb] [--res 2048] [--preview build/preview]

The app keeps its live canvas CRT (radar.js: PlaneGeometry 1.9 x 1.5 at local (0, 2.55, 0.72), rotation.x = -0.5) and
its cyan status lamp (1.3, 1.6, 0.82); this model frames them. Procedural Cycles materials (edge wear from a wide Bevel
node, chips, cavity grime, crinkle finish, brushed aluminium, bevelled edges from a narrow Bevel node) are baked into
one 2K atlas: albedo (AO multiplied in), ORM (G roughness, B metalness) and a tangent-space normal map.
"""

import argparse
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = Path(__file__).parent
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--out", default=str(HERE / "build" / "radar-console.glb"))
ap.add_argument("--res", type=int, default=2048)
ap.add_argument("--preview", default="")
ap.add_argument("--labels", default=str(HERE / "labels" / "labels.json"))
args = ap.parse_args(argv)
L = json.loads(Path(args.labels).read_text(encoding="utf-8"))["radar"]
BUILD = Path(args.out).parent
BUILD.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def V(x, y, z):
    """three.js local (y up, +z front) -> Blender."""
    return Vector((x, -z, y))


def Bv(v):
    return Vector((v[0], -v[2], v[1]))


# the screen plane contract (radar.js)
TILT = 0.5
C = Vector((0, 2.55, 0.72))
U = Vector((0, math.cos(TILT), -math.sin(TILT)))      # up the screen
N = Vector((0, math.sin(TILT), math.cos(TILT)))       # out of the screen
X = Vector((1, 0, 0))


def pc(u, x, n):
    return C + X * x + U * u + N * n


# ---- procedural materials ---------------------------------------------------------------------------------------
def lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgb(c):
    return (*[lin(v) for v in c], 1.0)


def proc_mat(name, base, rough, metal=0.0, wear=0.0, crinkle=0.0, brushed=False, grime=0.35):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    n, l = nt.nodes, nt.links
    b = n.get("Principled BSDF")
    tc = n.new("ShaderNodeTexCoord")
    geo = n.new("ShaderNodeNewGeometry")
    wide = n.new("ShaderNodeBevel")
    wide.inputs["Radius"].default_value = 0.03
    wide.samples = 8
    narrow = n.new("ShaderNodeBevel")
    narrow.inputs["Radius"].default_value = 0.006
    narrow.samples = 8
    dot = n.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    l.new(wide.outputs["Normal"], dot.inputs[0])
    l.new(geo.outputs["Normal"], dot.inputs[1])
    edge = n.new("ShaderNodeMapRange")                     # 1 - dot, stretched: 0 flat .. 1 on edges
    edge.inputs["From Min"].default_value, edge.inputs["From Max"].default_value = 1.0, 0.93
    l.new(dot.outputs["Value"], edge.inputs["Value"])
    chips = n.new("ShaderNodeTexNoise")
    chips.inputs["Scale"].default_value = 38.0
    chips.inputs["Detail"].default_value = 10.0
    l.new(tc.outputs["Object"], chips.inputs["Vector"])
    cmap = n.new("ShaderNodeMapRange")
    cmap.inputs["From Min"].default_value, cmap.inputs["From Max"].default_value = 0.45, 0.66
    l.new(chips.outputs["Fac"], cmap.inputs["Value"])
    add = n.new("ShaderNodeMath")
    add.operation = "MULTIPLY_ADD"                          # edge * 3 + chips
    add.inputs[1].default_value = 3.0
    l.new(edge.outputs["Result"], add.inputs[0])
    l.new(cmap.outputs["Result"], add.inputs[2])
    wmap = n.new("ShaderNodeMapRange")
    wmap.inputs["From Min"].default_value, wmap.inputs["From Max"].default_value = 1.5, 1.8   # soft chip edges
    l.new(add.outputs["Value"], wmap.inputs["Value"])
    wear_f = n.new("ShaderNodeMath")
    wear_f.operation = "MULTIPLY"
    wear_f.inputs[1].default_value = wear
    l.new(wmap.outputs["Result"], wear_f.inputs[0])
    ao = n.new("ShaderNodeAmbientOcclusion")
    ao.inputs["Distance"].default_value = 0.12
    gmap = n.new("ShaderNodeMapRange")                     # cavity -> grime amount
    gmap.inputs["From Min"].default_value, gmap.inputs["From Max"].default_value = 0.5, 1.0
    gmap.inputs["To Min"].default_value, gmap.inputs["To Max"].default_value = grime, 0.0
    l.new(ao.outputs["AO"], gmap.inputs["Value"])
    big = n.new("ShaderNodeTexNoise")
    big.inputs["Scale"].default_value = 3.0
    l.new(tc.outputs["Object"], big.inputs["Vector"])
    # colour: paint -> bare aluminium where worn, darkened by grime and large mottling
    mixw = n.new("ShaderNodeMix")
    mixw.data_type = "RGBA"
    sock = lambda node, name, kind, out=False: next(s for s in (node.outputs if out else node.inputs)
                                                    if s.name == name and s.type == kind and s.enabled)
    l.new(wear_f.outputs["Value"], sock(mixw, "Factor", "VALUE"))
    sock(mixw, "A", "RGBA").default_value = rgb(base)
    sock(mixw, "B", "RGBA").default_value = rgb((158, 160, 160))
    dark = n.new("ShaderNodeMix")
    dark.data_type, dark.blend_type = "RGBA", "MULTIPLY"
    l.new(gmap.outputs["Result"], sock(dark, "Factor", "VALUE"))
    l.new(sock(mixw, "Result", "RGBA", True), sock(dark, "A", "RGBA"))
    sock(dark, "B", "RGBA").default_value = rgb((40, 34, 28))
    mott = n.new("ShaderNodeMix")
    mott.data_type, mott.blend_type = "RGBA", "MULTIPLY"
    sock(mott, "Factor", "VALUE").default_value = 0.18
    l.new(sock(dark, "Result", "RGBA", True), sock(mott, "A", "RGBA"))
    l.new(big.outputs["Color"], sock(mott, "B", "RGBA"))
    l.new(sock(mott, "Result", "RGBA", True), b.inputs["Base Color"])
    # roughness and metal
    rmix = n.new("ShaderNodeMapRange")
    # worn spots: rubbed, slightly rough, partly metallic aluminium, so they read lighter, not as dark holes
    rmix.inputs["To Min"].default_value, rmix.inputs["To Max"].default_value = rough, 0.45
    l.new(wear_f.outputs["Value"], rmix.inputs["Value"])
    radd = n.new("ShaderNodeMath")
    radd.operation = "MULTIPLY_ADD"
    radd.inputs[1].default_value = 0.35
    l.new(gmap.outputs["Result"], radd.inputs[0])
    l.new(rmix.outputs["Result"], radd.inputs[2])
    rcl = n.new("ShaderNodeClamp")
    rcl.inputs["Min"].default_value, rcl.inputs["Max"].default_value = 0.2, 0.92
    l.new(radd.outputs["Value"], rcl.inputs["Value"])
    l.new(rcl.outputs["Result"], b.inputs["Roughness"])
    mm = n.new("ShaderNodeMapRange")
    mm.inputs["To Min"].default_value, mm.inputs["To Max"].default_value = metal, max(metal, 0.55)
    l.new(wear_f.outputs["Value"], mm.inputs["Value"])
    l.new(mm.outputs["Result"], b.inputs["Metallic"])
    # normal: crinkle / brushed / chip relief -> bump -> narrow bevel (rounded edges baked into the normal map)
    det = n.new("ShaderNodeTexNoise")
    det.inputs["Scale"].default_value = 420.0 if crinkle else 160.0
    det.inputs["Detail"].default_value = 4.0
    if brushed:
        mp = n.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (1.0, 1.0, 40.0)
        l.new(tc.outputs["Object"], mp.inputs["Vector"])
        l.new(mp.outputs["Vector"], det.inputs["Vector"])
    else:
        l.new(tc.outputs["Object"], det.inputs["Vector"])
    hsum = n.new("ShaderNodeMath")
    hsum.operation = "MULTIPLY_ADD"
    hsum.inputs[1].default_value = crinkle if crinkle else (0.15 if brushed else 0.05)
    l.new(det.outputs["Fac"], hsum.inputs[0])
    neg = n.new("ShaderNodeMath")
    neg.operation = "MULTIPLY"
    neg.inputs[1].default_value = -0.6
    l.new(wear_f.outputs["Value"], neg.inputs[0])
    l.new(neg.outputs["Value"], hsum.inputs[2])
    bump = n.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35
    bump.inputs["Distance"].default_value = 0.002
    l.new(hsum.outputs["Value"], bump.inputs["Height"])
    l.new(bump.outputs["Normal"], narrow.inputs["Normal"])
    l.new(narrow.outputs["Normal"], b.inputs["Normal"])
    return name


PAINT = proc_mat("paint", (78, 92, 76), 0.62, wear=1.0)
CRINKLE = proc_mat("crinkle", (30, 32, 31), 0.72, wear=0.25, crinkle=0.6)
ALU = proc_mat("alu", (168, 170, 172), 0.3, metal=1.0, brushed=True, grime=0.2)
BAKELITE = proc_mat("bakelite", (20, 18, 16), 0.32, grime=0.1)
CREAM = proc_mat("cream", (224, 216, 192), 0.55, grime=0.25)
INK = proc_mat("ink", (16, 16, 16), 0.6, grime=0.0)
YELLOW = proc_mat("yellow", (214, 166, 34), 0.5, wear=0.6)
RUBBER = proc_mat("rubber", (24, 24, 24), 0.9, grime=0.1)


def emissive(name, c, strength=3.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = rgb(tuple(v * 0.3 for v in c))
    b.inputs["Roughness"].default_value = 0.15
    b.inputs["Emission Color"].default_value = rgb(c)
    b.inputs["Emission Strength"].default_value = strength
    return name


# ---- geometry helpers --------------------------------------------------------------------------------------------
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


def frame(r, u, n):
    """Rotation whose local x, y, z map to the three.js directions r, u, n."""
    M = Matrix.Identity(4)
    for i, v in enumerate((Bv(r), Bv(u), Bv(n))):
        for k in range(3):
            M[k][i] = v[k]
    return M


FRONT = frame(X, Vector((0, 1, 0)), Vector((0, 0, 1)))
PANEL = frame(X, U, N)
DESK = frame(X, Vector((0, 0, -1)), Vector((0, 1, 0)))


def obox(g, mat, c, size, rot=FRONT):
    M = Matrix.Translation(Bv(c)) @ rot @ Matrix.Diagonal((*size, 1))
    g.tag(bmesh.ops.create_cube(g.bm, size=1.0, matrix=M)["verts"], mat)


def ocyl(g, mat, a, b, r, seg=20, smooth=True):
    a, b = Bv(a), Bv(b)
    d = b - a
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    M = Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4()
    vs = bmesh.ops.create_cone(g.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r,
                               depth=d.length, matrix=M)["verts"]
    g.tag(vs, mat, smooth)
    for f in {f for v in vs for f in v.link_faces}:
        if len(f.verts) > 4:
            f.smooth = False


def prism_x(g, mat, pts_yz, x0, x1):
    """Side profile polygon (y, z) extruded along x."""
    a = [g.bm.verts.new(V(x0, y, z)) for y, z in pts_yz]
    b = [g.bm.verts.new(V(x1, y, z)) for y, z in pts_yz]
    g.bm.faces.new(a)
    g.bm.faces.new(list(reversed(b)))
    for i in range(len(a)):
        j = (i + 1) % len(a)
        g.bm.faces.new([a[i], a[j], b[j], b[i]])
    g.tag(a + b, mat)


def pprism(g, mat, pts_un, x0, x1):
    """Polygon in the panel's (u, n) plane extruded along x (the hood cheeks)."""
    a = [g.bm.verts.new(Bv(pc(u, x0, n))) for u, n in pts_un]
    b = [g.bm.verts.new(Bv(pc(u, x1, n))) for u, n in pts_un]
    g.bm.faces.new(a)
    g.bm.faces.new(list(reversed(b)))
    for i in range(len(a)):
        j = (i + 1) % len(a)
        g.bm.faces.new([a[i], a[j], b[j], b[i]])
    g.tag(a + b, mat)


def text(g, mat, body, size, c, rot, depth=0.002):
    cu = bpy.data.curves.new("txt", type="FONT")
    cu.body, cu.size, cu.extrude = body, size, depth
    cu.align_x, cu.align_y, cu.resolution_u = "CENTER", "CENTER", 2
    ob = bpy.data.objects.new("txt", cu)
    scene.collection.objects.link(ob)
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    M = Matrix.Translation(Bv(c)) @ rot
    vs = [g.bm.verts.new(M @ v.co) for v in me.vertices]
    for p in me.polygons:
        try:
            g.bm.faces.new([vs[i] for i in p.vertices])
        except ValueError:
            pass
    g.tag(vs, mat)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)


# ---- the console -------------------------------------------------------------------------------------------------
G = Group("RadarConsole")
LAMPS = Group("RadarLamps")
HW = 1.6

# body: side profile extruded across the width (front at z = 0.85, desk to 1.45, sloped scope panel, flat top)
u_b, u_t = -0.8665, 0.98
pb, pt = pc(u_b, 0, -0.02), pc(u_t, 0, -0.02)
prism_x(G, PAINT, [(0.12, -0.80), (0.12, 0.85), (1.70, 0.85), (1.70, 1.45), (1.78, 1.45),
                   (pb.y, pb.z), (pt.y, pt.z), (pt.y, -0.80)], -HW, HW)
obox(G, RUBBER, (0, 0.06, -0.02), (3.0, 0.12, 1.42))                                       # toe kick
obox(G, ALU, (0, 1.74, 1.456), (2 * HW, 0.08, 0.012))                                       # desk edge trim
# scope panel plate (black crinkle) on the slope
cu_mid = (u_b + u_t) / 2
obox(G, CRINKLE, pc(cu_mid, 0, -0.014), (2 * HW - 0.08, u_t - u_b - 0.02, 0.012), PANEL)
# bezel: aluminium frame that overlaps the canvas edges by 2 cm
for cu_, su in ((0.795, 0.13), (-0.795, 0.13)):
    obox(G, ALU, pc(cu_, 0, 0.0185), (2.16, su, 0.053), PANEL)
for cx in (-1.005, 1.005):
    obox(G, ALU, pc(0, cx, 0.0185), (0.15, 1.46, 0.053), PANEL)
for cx in (-1.005, 1.005):                                                                  # bezel screws
    for cu_ in (-0.795, 0.795):
        ocyl(G, BAKELITE, pc(cu_, cx, 0.045), pc(cu_, cx, 0.052), 0.014, 10)
# hood: top shelf + tapered cheeks
obox(G, PAINT, pc(0.94, 0, 0.255), (2.4, 0.04, 0.53), PANEL)
for x0 in (-1.2, 1.16):
    pprism(G, PAINT, [(-0.86, -0.01), (-0.86, 0.1), (0.96, 0.52), (0.96, -0.01)], x0, x0 + 0.04)
# side pods: knobs with skirts, pointers and labels
for i, (x, uu) in enumerate([(-1.39, 0.5), (-1.39, 0.05), (-1.39, -0.4), (1.39, 0.5), (1.39, 0.05), (1.39, -0.4)]):
    ocyl(G, ALU, pc(uu, x, -0.008), pc(uu, x, 0.008), 0.078, 24)
    ocyl(G, BAKELITE, pc(uu, x, 0.008), pc(uu, x, 0.075), 0.055, 24)
    ang = 0.6 * (i - 2.5)
    r = X * math.cos(ang) + U * math.sin(ang)
    obox(G, CREAM, pc(uu, x, 0.076) + r * 0.03, (0.045, 0.008, 0.004), frame(r, U.cross(N).cross(r) if False else N.cross(r), N))
    text(G, CREAM, L["knobs"][i], 0.042, pc(uu + 0.12, x, -0.0075), PANEL)
# desk: toggle switches with labels
for i, x in enumerate([-1.25 + k * 0.5 for k in range(6)]):
    obox(G, ALU, (x, 1.785, 1.30), (0.09, 0.01, 0.07), FRONT)
    ocyl(G, ALU, (x, 1.79, 1.30), (x, 1.865, 1.335), 0.008, 10)
    ocyl(G, BAKELITE, (x, 1.862, 1.334), (x, 1.872, 1.339), 0.013, 10)
    text(G, INK, L["switches"][i], 0.032, (x, 1.7825, 1.405), DESK)
# lower cabinet front: access panels, screws, louvres, handles
for cx in (-0.775, 0.775):
    obox(G, PAINT, (cx, 0.82, 0.856), (1.45, 1.08, 0.012))
    for dx in (-0.685, 0.685):
        for dy in (-0.5, 0.5):
            ocyl(G, ALU, (cx + dx, 0.82 + dy, 0.862), (cx + dx, 0.82 + dy, 0.868), 0.012, 8)
obox(G, RUBBER, (-0.775, 0.6, 0.8625), (1.2, 0.5, 0.005))
for k in range(7):
    obox(G, PAINT, (-0.775, 0.39 + k * 0.07, 0.876), (1.15, 0.02, 0.04),
         frame(X, Vector((0, math.cos(0.6), math.sin(0.6))), Vector((0, -math.sin(0.6), math.cos(0.6)))))
for cx in (-0.775, 0.775):
    x0, x1 = cx - 0.25, cx + 0.25
    ocyl(G, ALU, (x0, 1.24, 0.905), (x1, 1.24, 0.905), 0.013, 10)
    for x in (x0, x1):
        ocyl(G, ALU, (x, 1.24, 0.862), (x, 1.24, 0.905), 0.011, 8)
# gauges
for gi, gx in enumerate((0.45, 1.08)):
    ocyl(G, ALU, (gx, 0.98, 0.862), (gx, 0.98, 0.89), 0.12, 32)
    ocyl(G, CREAM, (gx, 0.98, 0.89), (gx, 0.98, 0.893), 0.1, 32)
    for t in range(9):
        a = math.radians(-120 + t * 30)
        d = Vector((math.sin(a), math.cos(a), 0))
        obox(G, INK, (gx + d.x * 0.08, 0.98 + d.y * 0.08, 0.8945), (0.004, 0.02, 0.002),
             frame(Vector((d.y, -d.x, 0)), d, Vector((0, 0, 1))))
    a = math.radians(-40 + gi * 65)
    d = Vector((math.sin(a), math.cos(a), 0))
    obox(G, INK, (gx + d.x * 0.04, 0.98 + d.y * 0.04, 0.896), (0.006, 0.085, 0.002), frame(Vector((d.y, -d.x, 0)), d, Vector((0, 0, 1))))
    ocyl(G, INK, (gx, 0.98, 0.893), (gx, 0.98, 0.899), 0.012, 12)
# model plate, warning plate, lamps (the app's cyan lamp sits at x = 1.3)
obox(G, ALU, (0.575, 1.55, 0.856), (0.78, 0.15, 0.006))
text(G, INK, L["plate"], 0.05, (0.575, 1.55, 0.8605), FRONT)
obox(G, YELLOW, (0.775, 0.42, 0.8655), (0.74, 0.12, 0.006))           # on top of access panel B (front 0.862)
text(G, INK, L["warning"], 0.046, (0.775, 0.42, 0.8695), FRONT)
lamp_cols = [(70, 255, 120), (255, 60, 40), (255, 170, 40)]
for i, x in enumerate((-1.35, -1.08, -0.81)):
    ocyl(G, ALU, (x, 1.56, 0.85), (x, 1.56, 0.872), 0.05, 20)
    ocyl(LAMPS, emissive(f"lamp_{i}", lamp_cols[i]), (x, 1.56, 0.872), (x, 1.56, 0.892), 0.034, 20)
    text(G, INK, L["lamps"][i], 0.032, (x, 1.45, 0.8505), FRONT)
ocyl(G, ALU, (1.3, 1.6, 0.85), (1.3, 1.6, 0.862), 0.1, 24)
text(G, INK, L["lamps"][3], 0.032, (1.3, 1.45, 0.8505), FRONT)
# sides: vent slots and carry handles; top vents
for sx in (-1, 1):
    for k in range(10):
        obox(G, RUBBER, (sx * (HW + 0.003), 0.95, -0.36 + k * 0.08), (0.006, 0.7, 0.025))
    ocyl(G, ALU, (sx * (HW + 0.06), 2.4, -0.25), (sx * (HW + 0.06), 2.4, 0.25), 0.016, 10)
    for z in (-0.25, 0.25):
        ocyl(G, ALU, (sx * HW, 2.4, z), (sx * (HW + 0.06), 2.4, z), 0.013, 8)
for k in range(8):
    obox(G, RUBBER, (0, pt.y + 0.003, -0.7 + k * 0.07), (2.4, 0.006, 0.022))

root = bpy.data.objects.new("RadarConsole01", None)
scene.collection.objects.link(root)
root["cp_native"] = 1
root["cp_model"] = "radar-console"


def realize(g):
    bmesh.ops.recalc_face_normals(g.bm, faces=g.bm.faces)
    me = bpy.data.meshes.new(g.name)
    g.bm.to_mesh(me)
    g.bm.free()
    for m in g.mats:
        me.materials.append(bpy.data.materials[m])
    ob = bpy.data.objects.new(g.name, me)
    scene.collection.objects.link(ob)
    ob.parent = root
    return ob


body, lamps = realize(G), realize(LAMPS)

# ---- UVs and bake ----------------------------------------------------------------------------------------------------
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.003)
bpy.ops.object.mode_set(mode="OBJECT")

RES = args.res
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
world = bpy.data.worlds.new("bake")
scene.world = world
world.light_settings.distance = 0.25
scene.render.bake.margin = 8
scene.render.bake.target = "IMAGE_TEXTURES"
bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 0, 0))           # floor for AO
floor = bpy.context.active_object
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.context.view_layer.objects.active = body


def target(name, color):
    img = bpy.data.images.new(name, RES, RES, alpha=False)
    img.colorspace_settings.name = "sRGB" if color else "Non-Color"
    for slot in body.material_slots:
        nt = slot.material.node_tree
        node = nt.nodes.get("bake_target") or nt.nodes.new("ShaderNodeTexImage")
        node.name = "bake_target"
        node.image = img
        nt.nodes.active = node
    return img


def bake(kind, img_name, color, samples, rewire=None):
    img = target(img_name, color)
    scene.cycles.samples = samples
    saved = []
    if rewire:
        for slot in body.material_slots:
            nt = slot.material.node_tree
            b = nt.nodes["Principled BSDF"]
            out = nt.nodes["Material Output"]
            em = nt.nodes.new("ShaderNodeEmission")
            sock = b.inputs[rewire]
            if sock.is_linked:
                nt.links.new(sock.links[0].from_socket, em.inputs["Color"])
            else:
                v = sock.default_value
                em.inputs["Color"].default_value = (v, v, v, 1) if isinstance(v, float) else v
            nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
            saved.append((nt, b, out, em))
    bpy.ops.object.bake(type=kind)
    for nt, b, out, em in saved:
        nt.links.new(b.outputs["BSDF"], out.inputs["Surface"])
        nt.nodes.remove(em)
    print(f"  baked {kind} {img_name}")
    return img


def px(img):
    a = np.empty(RES * RES * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(RES, RES, 4)


ao = px(bake("AO", "radar_ao", False, 32))
nrm = bake("NORMAL", "radar_normal", False, 8)
rough = px(bake("ROUGHNESS", "radar_rough", False, 1))
alb_img = bake("EMIT", "radar_albedo_raw", True, 1, rewire="Base Color")
metal = px(bake("EMIT", "radar_metal", False, 1, rewire="Metallic"))
bpy.data.objects.remove(floor)

# compose: AO into the albedo (in linear), ORM pack
alb = px(alb_img)[..., :3]
lin_a = np.where(alb <= 0.04045, alb / 12.92, ((alb + 0.055) / 1.055) ** 2.4)
lin_a *= (0.25 + 0.75 * ao[..., :1]) ** 0.9
srgb_a = np.where(lin_a <= 0.0031308, lin_a * 12.92, 1.055 * np.power(np.clip(lin_a, 0, 1), 1 / 2.4) - 0.055)


def save(name, rgb3, color):
    img = bpy.data.images.new(name, RES, RES, alpha=False)
    img.colorspace_settings.name = "sRGB" if color else "Non-Color"
    a = np.ones((RES, RES, 4), np.float32)
    a[..., :3] = np.clip(rgb3, 0, 1)
    img.pixels.foreach_set(a.ravel())
    img.filepath_raw = str(BUILD / f"{name}.png")
    img.file_format = "PNG"
    img.save()
    return img


albedo = save("radar_albedo", srgb_a, True)
orm = save("radar_orm", np.dstack([np.ones((RES, RES)), rough[..., 0], metal[..., 0]]), False)
nrm.filepath_raw = str(BUILD / "radar_normal.png")
nrm.file_format = "PNG"
nrm.save()

# final export material: one atlas material for the whole body
fm = bpy.data.materials.new("radar_body")
fm.use_nodes = True
n, l = fm.node_tree.nodes, fm.node_tree.links
b = n.get("Principled BSDF")
ia = n.new("ShaderNodeTexImage"); ia.image = albedo
l.new(ia.outputs["Color"], b.inputs["Base Color"])
io = n.new("ShaderNodeTexImage"); io.image = orm
sp = n.new("ShaderNodeSeparateColor")
l.new(io.outputs["Color"], sp.inputs["Color"])
l.new(sp.outputs["Green"], b.inputs["Roughness"])
l.new(sp.outputs["Blue"], b.inputs["Metallic"])
inn = n.new("ShaderNodeTexImage"); inn.image = nrm
nm = n.new("ShaderNodeNormalMap")
l.new(inn.outputs["Color"], nm.inputs["Color"])
l.new(nm.outputs["Normal"], b.inputs["Normal"])
body.data.materials.clear()
body.data.materials.append(fm)
for p in body.data.polygons:
    p.material_index = 0

out = Path(args.out)
bpy.ops.object.select_all(action="DESELECT")
for ob in (root, body, lamps):
    ob.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=str(out), export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
    export_image_format="WEBP", export_image_quality=88, export_extras=True, export_tangents=True,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
    export_draco_position_quantization=16, export_draco_texcoord_quantization=14)
tris = sum(len(p.vertices) - 2 for p in body.data.polygons) + sum(len(p.vertices) - 2 for p in lamps.data.polygons)
print(f"RESULT model=radar-console tris={tris} res={RES} size_kb={out.stat().st_size // 1024} out={out}")

# ---- preview (EEVEE) with a stand-in CRT ---------------------------------------------------------------------------------
if args.preview:
    pv = Path(args.preview)
    pv.mkdir(parents=True, exist_ok=True)
    g = Group("crt")
    crt = emissive("crt", (40, 160, 90), 1.2)
    obox(g, crt, pc(0, 0, 0), (1.9, 1.5, 0.002), PANEL)
    realize(g)
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 48
    scene.render.resolution_x, scene.render.resolution_y = 1280, 900
    scene.view_settings.view_transform = "AgX"
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.02, 0.025, 0.03, 1)
    for loc, e, c in (((2.5, 3.5, 4.0), 900, (1.0, 0.85, 0.7)), ((-3.0, 2.5, 2.0), 400, (0.6, 0.8, 1.0)),
                      ((0.0, 4.5, -2.0), 600, (0.5, 0.9, 1.0))):
        lt = bpy.data.objects.new("l", bpy.data.lights.new("l", "AREA"))
        lt.data.energy, lt.data.color, lt.data.size = e, c, 1.5
        lt.location = V(*loc)
        lt.rotation_euler = (V(0, 1.5, 0) - lt.location).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lt)
    bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 0, 0))
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    for name, pos, look, lens in (("radar_front", (-0.55, 2.9, 3.9), (0, 2.4, 0.7), 35),
                                  ("radar_three_quarter", (3.6, 2.6, 4.2), (0, 1.7, 0.3), 32),
                                  ("radar_detail", (0.9, 1.75, 2.0), (0.6, 1.2, 0.85), 40)):
        cam.location = V(*pos)
        cam.data.lens = lens
        cam.rotation_euler = (V(*look) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(pv / f"{name}.png")
        bpy.ops.render.render(write_still=True)
    print(f"RESULT previews={pv}")
