"""Post-processing for the airbase assets.

    blender --background --factory-startup --python-exit-code 1 --python post_build.py -- \
        --jet <path to 'fighter jet 3d model (1).glb'> --env build/env

1. jet-lod.glb: the jet decimated to ~10% for the parked copies (same textures).
2. terrain.glb: vertices under the airfield (x -300..300, z 10..780) sunk 0.6 m so the airfield mesh never z-fights.
"""

import argparse
import sys
from pathlib import Path

import bpy

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import airfield_tex as AF  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--jet", required=True)
ap.add_argument("--env", default=str(HERE / "build" / "env"))
ap.add_argument("--ratio", type=float, default=0.1)
ap.add_argument("--cut-cliff", action="store_true", help="remove terrain under cliff.glb (cliff_build.py)")
ap.add_argument("--skip-jet", action="store_true")
args = ap.parse_args(argv)
ENV = Path(args.env)


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def export(path, **kw):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_selection=True, export_apply=True,
                              export_yup=True, export_image_format="WEBP", export_extras=True,
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6, **kw)


# 1) jet LOD
if not args.skip_jet:
  fresh()
  bpy.ops.import_scene.gltf(filepath=args.jet)
  for ob in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
      m = ob.modifiers.new("dec", "DECIMATE")
      m.ratio = args.ratio
      bpy.context.view_layer.objects.active = ob
      bpy.ops.object.modifier_apply(modifier="dec")
  tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH")
  export(ENV / "jet-lod.glb", export_image_quality=80)
  print(f"RESULT jet-lod tris={tris} kb={(ENV / 'jet-lod.glb').stat().st_size // 1024}")

# 2) terrain under the airfield
fresh()
bpy.ops.import_scene.gltf(filepath=str(ENV / "terrain.glb"))
ter = next(o for o in bpy.context.scene.objects if o.type == "MESH")
mw = ter.matrix_world
inv = mw.inverted()
moved = 0
for v in ter.data.vertices:
    w = mw @ v.co
    x3, z3 = w.x, -w.y
    if AF.X0 - 2 <= x3 <= AF.X1 + 2 and AF.Z0 - 2 <= z3 <= AF.Z1 + 2 and w.z < 1.0:
        w.z = -0.6
        v.co = inv @ w
        moved += 1
    # keep the cliff at the portal no taller than the portal (44 m), rising steeply behind it, so the cut-out
    # for the hangar never opens above the portal's coping (terrain_fn.portal_cap does the same)
    if abs(x3) < 52 and -60 < z3 < 12:
        cap = 44.0 + 2.5 * max(0.0, -6.0 - z3)
        if w.z > cap:
            w.z = cap
            v.co = inv @ w
            moved += 1
if args.cut_cliff:
    # cliff.glb replaces the terrain around the portal: drop baked faces inside its footprint (10 m inset)
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(ter.data)
    kill = []
    for f in bm.faces:
        ws = [mw @ v.co for v in f.verts]
        if all(-190 < w.x < 190 and -220 < -w.y < 20 for w in ws) and max(w.z for w in ws) > 0.5:
            kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context="FACES_ONLY")
    bm.to_mesh(ter.data)
    bm.free()
    print(f"RESULT terrain cut under cliff: {len(kill)} faces")
ter["cp_unlit"] = 1
export(ENV / "terrain.glb", export_image_quality=86, export_normals=False, export_vertex_color="NONE",
       export_draco_position_quantization=18, export_draco_texcoord_quantization=16)
print(f"RESULT terrain sunk={moved} kb={(ENV / 'terrain.glb').stat().st_size // 1024}")
