"""Repack the downloaded Poly Haven (CC0) props as compact GLBs for the site (Draco geometry, WebP textures).

    blender --background --factory-startup --python-exit-code 1 --python polyhaven_props.py -- \
        --src ../downloads/polyhaven/models --out <wwwroot>/assets/props

Each prop is re-centred on its footprint with its base at y = 0, so the app can place it straight on the floor.
Prints each prop's size (metres) for the layout.
"""
import argparse
import sys
from pathlib import Path

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--src", required=True)
ap.add_argument("--out", required=True)
args = ap.parse_args(argv)
OUT = Path(args.out)
OUT.mkdir(parents=True, exist_ok=True)

for d in sorted(Path(args.src).iterdir()):
    gl = next(d.glob("*.gltf"), None)
    if not gl:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(gl))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    shift = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    for o in bpy.context.scene.objects:
        if o.parent is None:
            o.location -= shift
    bpy.ops.object.select_all(action="SELECT")
    out = OUT / f"{d.name.lower()}.glb"
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", use_selection=True, export_yup=True,
                              export_image_format="WEBP", export_image_quality=85,
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
    size = hi - lo
    tris = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
    print(f"PROP {out.name}: {size.x:.2f} x {size.z:.2f} x {size.y:.2f} m (w x h x d), {tris} tris, {out.stat().st_size // 1024} KB")
