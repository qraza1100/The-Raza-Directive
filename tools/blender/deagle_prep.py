"""Fit the downloaded Desert Eagle to the pilot's rig (js/world/gunplay.js) and slim it for the web.

    blender --background --factory-startup --python-exit-code 1 --python deagle_prep.py -- \
        ../downloads/sketchfab/desert_eagle.glb build/env/pistol.glb

Source: "Desert Eagle" by ELIZION, https://sketchfab.com/3d-models/desert-eagle-cabde59f5cf24effaf80536e35d04e95,
CC BY 4.0 (credited in assets/README.txt and the site's credits). Centimetres, muzzle along -Y, up +Z, the gun's
right side toward -X, the slide's parts grouped under Group001, a .50 round (case + bullet) parked in the frame.

Out (three.js axes: barrel +x, up +y, the gun's right side +z; metres; origin at the trigger):
  Pistol     root; children "Frame" (barrel, frame, grip, hammer, trigger, levers, magazine: fixed), "Slide" (moves
             along -x when it cycles), empties "Muzzle" (bore exit), "Port" (ejection port), "GripPoint" (palm)
  Round      a live .50 round, centred, bullet toward +x
  Case       an empty case, centred, mouth toward +x
Textures: 4K PNG -> 1K WebP (106 MB -> a few MB).
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = argv[0], argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=SRC)

# ---- bake every part's world transform into its mesh, drop the empties ----------------------------------------------
meshes = [o for o in scene.objects if o.type == "MESH"]
for o in meshes:
    mw = o.matrix_world.copy()
    o.parent = None
    o.data.transform(mw)
    o.matrix_world = Matrix.Identity(4)
for o in [o for o in scene.objects if o.type != "MESH"]:
    bpy.data.objects.remove(o)


def part(prefix):
    return [o for o in meshes if o.name.startswith(prefix)]


def bbox(objs):
    vs = [v.co for o in objs for v in o.data.vertices]
    return (Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs))),
            Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs))))


# ---- into the rig's frame: origin on the trigger blade, muzzle +X (three +x), right side -Y (three +z), metres ------
tmn, tmx = bbox(part("Trigger"))
trig = Vector((0.0, (tmn.y + tmx.y) / 2, tmn.z + 0.3 * (tmx.z - tmn.z)))
T = Matrix.Scale(0.01, 4) @ Matrix.Rotation(math.radians(90), 4, "Z") @ Matrix.Translation(-trig)
for o in meshes:
    o.data.transform(T)

SLIDE = ("Slide_", "Safety_", "BoltMain_", "BoltAdd_", "RearSight_", "SlidePart_", "BoltButton_", "BoltBack_")
ROUND = ("BulletCase_", "Bullet_")
slide = [o for o in meshes if o.name.startswith(SLIDE)]
rnd = [o for o in meshes if o.name.startswith(ROUND)]
frame = [o for o in meshes if o not in slide and o not in rnd]

# empties from the geometry (Blender coords: x forward, -y = the gun's right, z up)
bmn, bmx = bbox(part("Barrel_"))
front = [v.co for v in part("Barrel_")[0].data.vertices if v.co.x > bmx.x - 0.003]
muzzle = sum(front, Vector()) / len(front)
smn, smx = bbox(slide)
emn, emx = bbox(part("BulletThrow_"))
port = Vector(((emn.x + emx.x) / 2 + 0.006, smn.y - 0.001, smx.z - 0.012))
gmn, gmx = bbox(part("Grip_"))
grip = Vector(((gmn.x + gmx.x) / 2, 0.0, (gmn.z + gmx.z) / 2))


def join(objs, name):
    for o in scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs):
        bpy.ops.object.join()
    ob = objs[0]
    ob.name = ob.data.name = name
    return ob


# an empty case from the case alone (copied before the joins remove the source objects)
case_src = part("BulletCase_")[0]
case_ob = case_src.copy(); case_ob.data = case_src.data.copy(); scene.collection.objects.link(case_ob)
frame_ob = join(frame, "Frame")
slide_ob = join(slide, "Slide")
# the round: centred on its own middle
round_ob = join(rnd, "RoundMesh")
for ob, nm in ((round_ob, "RoundMesh"), (case_ob, "CaseMesh")):
    mn, mx = bbox([ob])
    c = (mn + mx) / 2
    ob.data.transform(Matrix.Translation(-c))
    ob.name = ob.data.name = nm


def empty(name, parent=None, at=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    scene.collection.objects.link(e)
    e.parent = parent
    e.location = at
    return e


P = empty("Pistol")
frame_ob.parent = P
slide_ob.parent = P
empty("Muzzle", P, muzzle)
empty("Port", P, port)
empty("GripPoint", P, grip)
R = empty("Round"); round_ob.parent = R
C = empty("Case"); C.location = (0.5, 0, 0); case_ob.parent = C
R.location = (0.3, 0, 0)

# ---- slim the textures ------------------------------------------------------------------------------------------------
for img in bpy.data.images:
    if img.size[0] > 1024:
        img.scale(1024, 1024)

print("EMPTIES (three.js x, y, z): muzzle", [round(v, 4) for v in (muzzle.x, muzzle.z, -muzzle.y)],
      "port", [round(v, 4) for v in (port.x, port.z, -port.y)], "grip", [round(v, 4) for v in (grip.x, grip.z, -grip.y)])
mn, mx = bbox([frame_ob, slide_ob])
print("SIZE (m): length", round(mx.x - mn.x, 3), "height", round(mx.z - mn.z, 3), "width", round(mx.y - mn.y, 3))

R.location = C.location = (0, 0, 0)
bpy.ops.object.select_all(action="SELECT")
out = Path(OUT)
out.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
                          export_image_format="WEBP", export_image_quality=85, export_extras=True,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in (frame_ob, slide_ob, round_ob, case_ob))
print(f"RESULT {out.name} tris={tris} kb={out.stat().st_size // 1024}")
