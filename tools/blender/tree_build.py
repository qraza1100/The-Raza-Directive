"""Autumn birch trees for the airbase valley: bark and leaf-atlas textures, branching meshes, two LODs.

    python tree_tex.py --out build/env/tree_tex   (textures first: Blender has no Pillow)
    blender --background --factory-startup --python-exit-code 1 --python tree_build.py -- --out build/env

Writes build/env/birch.glb with objects Birch0..2 (about 3-4k triangles: a curved trunk, 16-22 primary branches,
twigs, and crossed alpha-cut leaf cards at the twig ends) and BirchLo0..2 (about 60 triangles: the trunk and a few
crown cards, for distance). Materials: "bark" (white birch bark with black lenticels, tileable) and "leaves" (an
RGBA atlas of autumn birch twigs; the app draws it alpha-tested and double-sided). Vertex colour R carries how
far a vertex is from its tree's trunk axis (0..1), so the wind shader bends twigs more than the trunk.
"""
import argparse
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--out", default=str(Path(__file__).parent / "build" / "env"))
args = ap.parse_args(argv)
OUT = Path(args.out)
TEX = OUT / "tree_tex"
TEX.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(5)


# ---- scene / materials --------------------------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def image_mat(name, path, alpha=False, rough=0.85):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(str(path))
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if alpha:
        nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    bsdf.inputs["Roughness"].default_value = rough
    return m


bark_mat = image_mat("bark", TEX / "birch_bark.png", rough=0.8)
leaf_mat = image_mat("leaves", TEX / "birch_leaves.png", alpha=True, rough=0.7)


# ---- geometry helpers ---------------------------------------------------------------------------------------------
class Builder:
    def __init__(self):
        self.v, self.uv, self.f, self.fuv, self.mat, self.flex = [], [], [], [], [], []

    def tube(self, pts, radii, sides, v_scale, flex):
        """A tapered tube along pts (list of Vector), bark UVs (u around, v along length / 0.6 m)."""
        rings = []
        length = 0.0
        for i, p in enumerate(pts):
            if i:
                length += (p - pts[i - 1]).length
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            a = t.orthogonal().normalized()
            b = t.cross(a).normalized()
            ring = []
            for k in range(sides + 1):
                ang = 2 * math.pi * k / sides
                q = p + (a * math.cos(ang) + b * math.sin(ang)) * radii[i]
                self.v.append(q)
                self.flex.append(flex[i])
                ring.append((len(self.v) - 1, (k / sides, length / v_scale)))
            rings.append(ring)
        for i in range(len(rings) - 1):
            for k in range(sides):
                a0, b0, a1, b1 = rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]
                self.f.append((a0[0], b0[0], a1[0], b1[0]))
                self.fuv.append((a0[1], b0[1], a1[1], b1[1]))
                self.mat.append(0)

    def card(self, centre, normal, up, size, tile, flex):
        """Two crossed alpha cards (leaf cluster) using atlas tile (tx, ty) of 4x4."""
        tx, ty = tile
        u0, v0, u1, v1 = tx / 4, 1 - (ty + 1) / 4, (tx + 1) / 4, 1 - ty / 4
        for rot in (0.0, math.pi / 2):
            n = (Matrix.Rotation(rot, 3, up) @ normal).normalized()
            side = up.cross(n).normalized()
            corners = [centre - side * size / 2, centre + side * size / 2,
                       centre + side * size / 2 + up * size, centre - side * size / 2 + up * size]
            idx = []
            for q in corners:
                self.v.append(q)
                self.flex.append(flex)
                idx.append(len(self.v) - 1)
            self.f.append(tuple(idx))
            self.fuv.append(((u0, v0), (u1, v0), (u1, v1), (u0, v1)))
            self.mat.append(1)

    def build(self, name):
        me = bpy.data.meshes.new(name)
        me.from_pydata([p[:] for p in self.v], [], self.f)
        uv = me.uv_layers.new(name="UVMap")
        li = 0
        for poly, fuv in zip(me.polygons, self.fuv):
            for k, loop in enumerate(poly.loop_indices):
                uv.data[loop].uv = fuv[k]
        me.polygons.foreach_set("material_index", self.mat)
        col = me.color_attributes.new("Col", "BYTE_COLOR", "POINT")
        for i, fl in enumerate(self.flex):
            col.data[i].color = (fl, 0.0, 0.0, 1.0)
        me.materials.append(bark_mat)
        me.materials.append(leaf_mat)
        me.update()
        ob = bpy.data.objects.new(name, me)
        scene.collection.objects.link(ob)
        return ob


def curve(p0, d0, length, segs, bend, droop, r):
    """Points along a branch that starts along d0, bends by a random sideways amount and droops/lifts."""
    pts = [p0.copy()]
    d = d0.normalized()
    side = d.orthogonal().normalized()
    side = Matrix.Rotation(r.uniform(0, 2 * math.pi), 3, d) @ side
    for i in range(segs):
        f = (i + 1) / segs
        d = (d + side * bend / segs + Vector((0, 0, droop)) / segs).normalized()
        pts.append(pts[-1] + d * length / segs)
    return pts


def birch(seed, lo=False):
    r = np.random.default_rng(seed)
    B = Builder()
    H = r.uniform(11.0, 14.0)
    R0 = r.uniform(0.16, 0.22)
    # trunk: a gentle S-curve
    tpts, trad, tflex = [], [], []
    lean = Vector((r.uniform(-0.25, 0.25), r.uniform(-0.25, 0.25), 0))
    NT = 3 if lo else 11
    for i in range(NT + 1):
        f = i / NT
        off = lean * (f ** 2) + Vector((math.sin(f * 4 + seed) * 0.12, math.cos(f * 3 + seed) * 0.12, 0)) * f
        tpts.append(Vector((0, 0, f * H)) + off)
        trad.append(R0 * (1 - 0.86 * f) + 0.02)
        tflex.append(0.0)
    B.tube(tpts, trad, 5 if lo else 7, 0.7, tflex)

    def trunk_at(f):
        x = f * NT
        i = min(int(x), NT - 1)
        return tpts[i].lerp(tpts[i + 1], x - i)

    tiles = [(x, y) for x in range(4) for y in range(4)]
    if lo:
        # distance version: a few big leaf cards around the crown
        for k in range(6):
            f = r.uniform(0.45, 0.9)
            az = r.uniform(0, 2 * math.pi)
            c = trunk_at(f) + Vector((math.cos(az), math.sin(az), 0)) * r.uniform(0.4, 1.4)
            B.card(c, Vector((math.cos(az), math.sin(az), 0)), Vector((0, 0, 1)), r.uniform(3.0, 4.2), tiles[r.integers(0, 16)], 1.0)
        return B
    golden = math.pi * (3 - math.sqrt(5))
    nb = int(r.integers(16, 23))
    for k in range(nb):
        f = 0.32 + 0.62 * (k / nb) + r.uniform(-0.02, 0.02)
        az = k * golden + r.uniform(-0.3, 0.3)
        out = Vector((math.cos(az), math.sin(az), 0))
        up_angle = math.radians(r.uniform(35, 62))
        d0 = (out * math.cos(up_angle) + Vector((0, 0, math.sin(up_angle)))).normalized()
        L = H * r.uniform(0.17, 0.3) * (1.15 - f) ** 0.6
        p0 = trunk_at(f)
        rb = trad[min(int(f * NT), NT)] * 0.42
        bpts = curve(p0, d0, L, 4, r.uniform(0.2, 0.6), r.uniform(-0.25, 0.15), r)
        brad = [rb * (1 - 0.8 * (i / 4)) + 0.006 for i in range(5)]
        B.tube(bpts, brad, 5, 0.5, [0.25 + 0.5 * (i / 4) for i in range(5)])
        # twigs from the outer half, each ending in a leaf cluster; a cluster at the branch tip too
        for j in range(int(r.integers(3, 7))):
            g = r.uniform(0.45, 0.95)
            seg = min(int(g * 4), 3)
            q0 = bpts[seg].lerp(bpts[seg + 1], g * 4 - seg)
            dd = (bpts[seg + 1] - bpts[seg]).normalized()
            tw_dir = (dd + Vector((r.uniform(-0.8, 0.8), r.uniform(-0.8, 0.8), r.uniform(-0.6, 0.3)))).normalized()
            tl = L * r.uniform(0.3, 0.5)
            tpts2 = curve(q0, tw_dir, tl, 3, 0.4, -0.35, r)
            B.tube(tpts2, [0.012, 0.009, 0.006, 0.004], 4, 0.3, [0.7, 0.8, 0.9, 1.0])
            for q in (tpts2[1], tpts2[2], tpts2[3]):
                nrm = Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-0.3, 0.3))).normalized()
                B.card(q - Vector((0, 0, 0.3)), nrm, Vector((r.uniform(-0.3, 0.3), r.uniform(-0.3, 0.3), 1)).normalized(),
                       r.uniform(0.8, 1.2), tiles[r.integers(0, 16)], 1.0)
        B.card(bpts[-1] - Vector((0, 0, 0.35)), out, Vector((0, 0, 1)), r.uniform(0.7, 1.0), tiles[r.integers(0, 16)], 1.0)
    # leader at the top
    for k in range(3):
        c = tpts[-1] + Vector((r.uniform(-0.4, 0.4), r.uniform(-0.4, 0.4), -r.uniform(0.2, 1.2)))
        B.card(c, Vector((r.uniform(-1, 1), r.uniform(-1, 1), 0)).normalized(), Vector((0, 0, 1)), r.uniform(0.7, 1.0), tiles[r.integers(0, 16)], 1.0)
    return B


objs = []
for i in range(3):
    objs.append(birch(11 + i * 7).build(f"Birch{i}"))
    objs.append(birch(11 + i * 7, lo=True).build(f"BirchLo{i}"))
for i, o in enumerate(objs):
    o.location = (i * 8.0, 0, 0)          # spread out only for previews; the app resets positions
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    print(f"TREE {o.name}: {tris} tris")

# preview render
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
scene.collection.objects.link(cam)
cam.location = (20, -42, 8)
cam.rotation_euler = (Vector((20, 0, 6)) - cam.location).to_track_quat("-Z", "Y").to_euler()
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 4
sun.rotation_euler = (0.9, 0.2, -0.8)
scene.collection.objects.link(sun)
w = bpy.data.worlds.new("w")
scene.world = w
w.use_nodes = True
w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.3, 0.33, 0.4, 1)
scene.camera = cam
scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x, scene.render.resolution_y = 1400, 700
scene.render.filepath = str(OUT / "birch_preview.png")
bpy.ops.render.render(write_still=True)
print("TREE preview", scene.render.filepath)

for o in objs:
    o.location = (0, 0, 0)
bpy.ops.object.select_all(action="DESELECT")
for o in objs:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT / "birch.glb"), export_format="GLB", use_selection=True, export_yup=True,
                          export_vertex_color="ACTIVE", export_all_vertex_colors=False,
                          export_image_format="WEBP", export_image_quality=88)
print(f"RESULT birch.glb kb={(OUT / 'birch.glb').stat().st_size // 1024}")
