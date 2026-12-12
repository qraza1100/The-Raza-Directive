"""Pose the rigged jet (surfaces deflected, gear part-way up, canopy open) and render check views.

    blender --background --factory-startup --python jet_rig_check.py -- --rig build/env/jet-rig.glb --out build/jet
"""
import argparse
import math
import sys
from pathlib import Path

import bpy
from mathutils import Quaternion, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--rig", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--gear", type=float, default=0.6)
args = ap.parse_args(argv)
OUT = Path(args.out)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=args.rig)
O = {o.name: o for o in scene.objects}


def three_axis_to_blender(a):
    return Vector((a[0], -a[2], a[1]))


def turn(name, ang):
    o = O.get(name)
    if not o:
        print("CHECK missing", name)
        return
    ax = o.get("axis")
    axis = three_axis_to_blender(ax) if ax else Vector((0, 1, 0))
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = Quaternion(axis.normalized(), ang) @ o.rotation_quaternion


turn("StabL", 0.35); turn("StabR", -0.35)
turn("RudderL", 0.45); turn("RudderR", 0.45)
turn("FlapL", 0.5); turn("FlapR", -0.3)
for g in ("GearNose", "GearL", "GearR"):
    if g in O:
        O[g].rotation_mode = "XYZ"
        O[g].rotation_euler[1] -= args.gear       # three Z (lateral) = Blender -Y
if "Hinge" in O:
    O["Hinge"].rotation_mode = "XYZ"
    O["Hinge"].rotation_euler[1] -= 0.95

scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x, scene.render.resolution_y = 1400, 900
w = bpy.data.worlds.new("w")
scene.world = w
w.use_nodes = True
w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.5, 0.52, 0.56, 1)
w.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 3
sun.rotation_euler = (0.7, 0.2, 0.6)
scene.collection.objects.link(sun)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.lens = 50
scene.collection.objects.link(cam)
scene.camera = cam
for nm, loc, at in (("rear34", (-20, 11, 7), (-3, 0, 0)), ("side", (-2, 22, -1), (-1, 0, -0.5)), ("top", (-4, 0, 16), (-4.01, 0, 0)), ("rear", (-22, 0, 1.5), (0, 0, 0))):
    cam.location = loc
    cam.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(OUT / f"rig_{nm}.png")
    bpy.ops.render.render(write_still=True)
    print("CHECK", scene.render.filepath)
