"""Look at the Tripo jet before rigging it: normalised to 15 m, centred like jet.js does, then side/top renders
and numeric profiles (spine height along x, rear cross-section clusters for the nozzles)."""
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

jet = sys.argv[sys.argv.index("--") + 1]
out = Path(sys.argv[sys.argv.index("--") + 2])
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=jet)
ob = next(o for o in bpy.context.scene.objects if o.type == "MESH")
bpy.context.view_layer.update()
me = ob.data
co = np.array([ob.matrix_world @ v.co for v in me.vertices])
lo, hi = co.min(0), co.max(0)
size = hi - lo
s = 15.0 / size.max()
co = (co - (lo + hi) / 2) * s
print("PROBE size m", np.round(size * s, 2))
# which end is the nose: the tail end carries the fins (tall); compare max height in the last 15% of each end
L = 15.0
front = co[co[:, 0] > L / 2 * 0.7]
back = co[co[:, 0] < -L / 2 * 0.7]
print("PROBE +x end: max z %.2f, span %.2f | -x end: max z %.2f, span %.2f" % (front[:, 2].max(), np.ptp(front[:, 1]), back[:, 2].max(), np.ptp(back[:, 1])))
# spine profile (top and bottom of the fuselage near the centreline) along x
for x in np.linspace(-7, 7, 15):
    sl = co[(np.abs(co[:, 0] - x) < 0.4) & (np.abs(co[:, 1]) < 0.35)]
    if len(sl):
        print("PROBE x %5.1f  top %.2f  bottom %.2f" % (x, sl[:, 2].max(), sl[:, 2].min()))
# lateral bottom profile (for main gear): bottom under y = +-1.0..1.6
for x in np.linspace(-4, 3, 8):
    for yy in (1.2, 1.8):
        sl = co[(np.abs(co[:, 0] - x) < 0.4) & (np.abs(np.abs(co[:, 1]) - yy) < 0.3)]
        if len(sl):
            print("PROBE x %5.1f |y| %.1f bottom %.2f" % (x, yy, sl[:, 2].min()))
# rear-most vertices: nozzle clusters
for end, sign in (("-x", -1), ("+x", 1)):
    ex = co[sign * co[:, 0] > L / 2 - 0.9]
    for side in (-1, 1):
        c = ex[side * ex[:, 1] > 0.05]
        if len(c):
            print(f"PROBE {end} end side {side:+d}: centre y %.2f z %.2f (n=%d)" % (c[:, 1].mean(), c[:, 2].mean(), len(c)))
# renders
ob.scale = (s, s, s)
ob.location = -(lo + hi) / 2 * s
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x, scene.render.resolution_y = 1200, 600
w = bpy.data.worlds.new("w"); scene.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.6, 0.62, 0.65, 1)
sun = bpy.data.objects.new("s", bpy.data.lights.new("s", "SUN")); sun.data.energy = 3; scene.collection.objects.link(sun)
sun.rotation_euler = (0.6, 0.2, 0.8)
cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); scene.collection.objects.link(cam); scene.camera = cam
cam.data.type = "ORTHO"; cam.data.ortho_scale = 17
for name, loc, rot in (("side", (0, -30, 0), (np.pi / 2, 0, 0)), ("top", (0, 0, 30), (0, 0, 0)), ("rear", (-30, 0, 0), (np.pi / 2, 0, -np.pi / 2))):
    cam.location = loc
    cam.rotation_euler = rot
    scene.render.filepath = str(out / f"jet_{name}.png")
    bpy.ops.render.render(write_still=True)
print("PROBE renders", out)
