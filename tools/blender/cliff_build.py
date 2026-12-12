"""The rock cliff around the hangar portal, as real lit geometry (the baked heightmap smears on vertical faces).

    blender --background --factory-startup --python-exit-code 1 --python cliff_build.py -- [--out build/env/cliff.glb]

Samples terrain_fn.height on a 1.5 m grid over x -170..170, z -70..30, pushes the surface outward along its normal
with 3D rock noise (strongest on steep faces, never inward, so it always covers the baked terrain the post-pass
removes underneath), cuts the hangar's volume out, assigns rock to steep faces and turf to ledges (world-scale box
UVs, tiling PBR from textures.py), bakes AO into vertex colours and exports cliff.glb (extras cp_native).
"""

import argparse
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import bkit as K  # noqa: E402
import terrain_fn as tf  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--tex", default=str(HERE / "build" / "tex"))
ap.add_argument("--out", default=str(HERE / "build" / "env" / "cliff.glb"))
ap.add_argument("--step", type=float, default=2.2)
args = ap.parse_args(argv)
K.setup(args.tex)

X0, X1, Z0, Z1 = -200.0, 200.0, -230.0, 30.0
ROCK = K.tex_mat("cliff_rock", "rock", 5.0)
TURF = K.tex_mat("cliff_turf", "moss", 3.0)

xs = np.arange(X0, X1 + 1e-6, args.step)
zs = np.arange(Z0, Z1 + 1e-6, args.step)
X, Z = np.meshgrid(xs, zs)
H = tf.height(X, Z)
dhdz, dhdx = np.gradient(H, zs, xs)
N = np.dstack([-dhdx, np.ones_like(H), -dhdz])
N /= np.linalg.norm(N, axis=2, keepdims=True)
steep = np.clip((1 - N[..., 1]) / 0.6, 0, 1)
# 3D-ish rock noise: two fbm fields on x/z and on height, so vertical faces get relief too
n1 = tf.fbm(X / 9.0 + H / 13.0, Z / 9.0 - H / 17.0, 5, seed=301)
n2 = tf.fbm(X / 3.0 + H / 4.0, Z / 3.0 + H / 5.0, 3, seed=307)
# big buttresses and gullies on steep faces (ridged, stretched vertically), then rock-scale relief
n3 = tf.ridged(X / 38.0 + H / 90.0, Z / 38.0 - H / 70.0, 4, seed=311)
disp = (7.0 * n3 * steep + 2.6 * (0.5 + 0.5 * n1) + 0.7 * (0.5 + 0.5 * n2)) * (0.25 + 0.75 * steep)
edge = np.minimum.reduce([X - X0, X1 - X, Z - Z0, Z1 - Z])
disp = disp * np.clip(edge / 20.0, 0.0, 1.0) + 0.35          # fade to a small lift at the border
disp = np.where(H < 0.5, 0.08, disp)                          # the flat valley floor stays put
P = np.dstack([X, H, Z]) + N * disp[..., None]

bm = bmesh.new()
rows, cols = X.shape
vs = [[bm.verts.new(K.V(*P[j, i])) for i in range(cols)] for j in range(rows)]
for j in range(rows - 1):
    for i in range(cols - 1):
        cx = (X[j, i] + X[j + 1, i + 1]) / 2
        cz = (Z[j, i] + Z[j + 1, i + 1]) / 2
        hmin = min(P[j, i, 1], P[j, i + 1, 1], P[j + 1, i, 1], P[j + 1, i + 1, 1])
        if abs(cx) < 27.5 and -31 < cz < 30 and hmin < 24.5:
            continue                                          # the hangar volume (the portal covers the hole)
        if max(H[j, i], H[j, i + 1], H[j + 1, i], H[j + 1, i + 1]) < 0.5:
            continue                                          # flat floor: the airfield / baked meadow covers it
        bm.faces.new([vs[j][i], vs[j + 1][i], vs[j + 1][i + 1], vs[j][i + 1]])
loose = [v for v in bm.verts if not v.link_faces]
bmesh.ops.delete(bm, geom=loose, context="VERTS")
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.normal_update()
for f in bm.faces:
    f.material_index = 1 if f.normal.z > 0.78 else 0
    f.smooth = True
me = bpy.data.meshes.new("Cliff")
bm.to_mesh(me)
bm.free()
me.materials.append(bpy.data.materials[ROCK])
me.materials.append(bpy.data.materials[TURF])
root = K.make_root("Cliff", "cliff")
ob = bpy.data.objects.new("Cliff", me)
K.scene.collection.objects.link(ob)
ob.parent = root
K.box_uvs([ob])
K.bake_vertex_ao([ob], distance=8.0, samples=32, splash=1.0, floor_size=1200)
tris, kb = K.export(args.out, root, [ob], quality=84)
print(f"RESULT model=cliff tris={tris} size_kb={kb} out={args.out}")
