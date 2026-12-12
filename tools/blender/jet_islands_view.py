"""Render the jet's loose parts in random colours with their index numbers, for picking rig parts by eye.

    blender --background --factory-startup --python jet_islands_view.py -- --jet "<glb>" --out build/jet
Views: main gear (left side), nose gear (left side), top (wings and tails), rear (tails and nozzles).
Island numbers match jet_islands.py (sorted by face count, largest first).
"""
import argparse
import colorsys
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--jet", required=True)
ap.add_argument("--out", default=str(Path(__file__).parent / "build" / "jet"))
args = ap.parse_args(argv)
OUT = Path(args.out)
OUT.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=args.jet)
body = next(o for o in scene.objects if o.type == "MESH")
bpy.context.view_layer.update()
mw = body.matrix_world.copy()
co = np.array([mw @ v.co for v in body.data.vertices])
lo, hi = co.min(0), co.max(0)
s = 15.0 / (hi - lo).max()
centre = Vector(((lo + hi) / 2).tolist())
body.parent = None
body.data.transform(Matrix.Translation(-centre * s) @ Matrix.Diagonal((s, s, s, 1)) @ mw)
body.matrix_world = Matrix.Identity(4)
for o in list(scene.objects):
    if o is not body:
        bpy.data.objects.remove(o)

# islands, ordered like jet_islands.py
bm = bmesh.new()
bm.from_mesh(body.data)
bm.faces.ensure_lookup_table()
seen, islands = set(), []
for f in bm.faces:
    if f.index in seen:
        continue
    stack, faces = [f], []
    seen.add(f.index)
    while stack:
        g = stack.pop()
        faces.append(g.index)
        for e in g.edges:
            for h in e.link_faces:
                if h.index not in seen:
                    seen.add(h.index)
                    stack.append(h)
    islands.append(faces)
order = sorted(range(len(islands)), key=lambda k: -len(islands[k]))
face_island = np.zeros(len(bm.faces), np.int32)
for rank, k in enumerate(order):
    face_island[islands[k]] = rank
cent = {}
for rank, k in enumerate(order):
    pts = np.array([v.co[:] for fi in islands[k] for v in bm.faces[fi].verts])
    cent[rank] = (pts.min(0) + pts.max(0)) / 2
bm.free()

# one material per island (colour by golden-ratio hue)
me = body.data
me.materials.clear()
mats = []
for rank in range(len(order)):
    m = bpy.data.materials.new(f"isl{rank}")
    m.use_nodes = True
    h = (rank * 0.61803) % 1.0
    r, g, b = colorsys.hsv_to_rgb(h, 0.75, 0.9)
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (r, g, b, 1)
    me.materials.append(m)
    mats.append(m)
me.polygons.foreach_set("material_index", face_island)
me.update()

lab_mat = bpy.data.materials.new("label")
lab_mat.use_nodes = True
nt = lab_mat.node_tree
nt.nodes.clear()
em = nt.nodes.new("ShaderNodeEmission")
em.inputs["Color"].default_value = (1, 1, 1, 1)
em.inputs["Strength"].default_value = 3
outn = nt.nodes.new("ShaderNodeOutputMaterial")
nt.links.new(em.outputs[0], outn.inputs[0])

scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x, scene.render.resolution_y = 1400, 1000
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.25, 0.25, 0.28, 1)
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 3
sun.rotation_euler = (0.6, 0.3, 0.8)
scene.collection.objects.link(sun)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.type = "ORTHO"
scene.collection.objects.link(cam)
scene.camera = cam

VIEWS = {
    # name: (camera location, look-at, ortho scale, label filter (centre box lo, hi), label offset toward camera)
    "gear_main": ((-3.2, 8, -1.9), (-3.2, 0, -1.9), 2.4, ((-4.2, 0.9, -2.8), (-2.2, 2.4, -0.8))),
    "gear_main_front": ((4, 1.75, -1.9), (-3.2, 1.75, -1.9), 1.6, ((-4.2, 0.9, -2.8), (-2.2, 2.4, -0.8))),
    "gear_nose": ((3.3, 8, -1.8), (3.3, 0, -1.8), 2.0, ((2.5, -0.6, -2.8), (4.3, 0.6, -0.8))),
    "top": ((-3.0, 0, 12), (-3.0, 0, 0), 11.0, ((-9, -6, -1.4), (0.5, 6, 0.5))),
    "rear": ((-16, 0, 0.3), (0, 0, 0.3), 7.5, ((-9, -6, -1.4), (-4.5, 6, 3))),
}
labels = []
for name, (loc, at, scale, (blo, bhi)) in VIEWS.items():
    for o in labels:
        bpy.data.objects.remove(o)
    labels = []
    cam.location = loc
    d = Vector(at) - Vector(loc)
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    cam.data.ortho_scale = scale
    toward = -d.normalized()
    for rank, c in cent.items():
        if not all(blo[i] <= c[i] <= bhi[i] for i in range(3)) or len(islands[order[rank]]) < 8:
            continue
        cu = bpy.data.curves.new(f"t{rank}", "FONT")
        cu.body = str(rank)
        cu.size = scale * 0.025
        cu.align_x = "CENTER"
        t = bpy.data.objects.new(f"t{rank}", cu)
        t.data.materials.append(lab_mat)
        t.location = Vector(c.tolist()) + toward * 3.0
        t.rotation_euler = cam.rotation_euler
        scene.collection.objects.link(t)
        labels.append(t)
    scene.render.filepath = str(OUT / f"islands_{name}.png")
    bpy.ops.render.render(write_still=True)
    print("VIEW", scene.render.filepath)
