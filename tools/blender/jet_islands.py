"""List the jet mesh's loose parts (islands) with their bounds, normalised like jet_rig.py (15 m, centred).

    blender --background --factory-startup --python jet_islands.py -- --jet "<glb>"
"""
import sys
import argparse
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--jet", required=True)
args = ap.parse_args(argv)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=args.jet)
body = next(o for o in bpy.context.scene.objects if o.type == "MESH")
bpy.context.view_layer.update()
mw = body.matrix_world.copy()
co = np.array([mw @ v.co for v in body.data.vertices])
lo, hi = co.min(0), co.max(0)
s = 15.0 / (hi - lo).max()
centre = Vector(((lo + hi) / 2).tolist())
body.parent = None
body.data.transform(Matrix.Translation(-centre * s) @ Matrix.Diagonal((s, s, s, 1)) @ mw)
body.matrix_world = Matrix.Identity(4)

bm = bmesh.new()
bm.from_mesh(body.data)
bm.faces.ensure_lookup_table()
print(f"ISL faces {len(bm.faces)} verts {len(bm.verts)} materials {len(body.data.materials)} uv {len(body.data.uv_layers)}")
seen = set()
islands = []
for f in bm.faces:
    if f.index in seen:
        continue
    stack = [f]
    seen.add(f.index)
    faces = []
    while stack:
        g = stack.pop()
        faces.append(g)
        for e in g.edges:
            for h in e.link_faces:
                if h.index not in seen:
                    seen.add(h.index)
                    stack.append(h)
    pts = np.array([v.co[:] for g in faces for v in g.verts])
    islands.append((len(faces), pts.min(0), pts.max(0)))
islands.sort(key=lambda t: -t[0])
print(f"ISL islands {len(islands)}")
import json
rows = []
for i, (n, a, b) in enumerate(islands):
    c = (a + b) / 2
    rows.append({"i": i, "n": n, "c": [round(float(v), 3) for v in c], "lo": [round(float(v), 3) for v in a], "hi": [round(float(v), 3) for v in b]})
out = Path(__file__).parent / "build" / "jet" / "islands.json"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(rows))
print(f"ISL wrote {out}")
