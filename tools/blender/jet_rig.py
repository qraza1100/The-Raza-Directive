"""Rig the supplied Tripo jet (one solid mesh) so the app can animate it.

    blender --background --factory-startup --python-exit-code 1 --python jet_rig.py -- \
        --jet "<fighter jet 3d model (1).glb>" [--out build/env/jet-rig.glb]

Normalises it the way jet.js does (longest axis 15 m along X, nose +X, bounding-box centre at the origin), then
separates parts by position (verified with jet_probe.py renders):
  Canopy  (child of Hinge at its rear edge: rotate Hinge about the lateral axis to open)
  GearNose / GearL / GearR  (leg pivots at the top of each leg: rotate to retract)
  WheelNose / WheelL / WheelR  (children of the legs, origins on the axles: spin about the lateral axis)
  NozzleL / NozzleR  (empties at the two engine exits, for the afterburner flames)
and adds a dark cockpit tub and seat under the canopy. Root extras: jet_rig = 1, ground_y (body centre height when
the wheels touch the ground).
"""

import argparse
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--jet", required=True)
ap.add_argument("--out", default=str(Path(__file__).parent / "build" / "env" / "jet-rig.glb"))
args = ap.parse_args(argv)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=args.jet)
body = next(o for o in scene.objects if o.type == "MESH")
for o in list(scene.objects):
    if o is not body and o.type != "MESH":
        o.select_set(False)
bpy.context.view_layer.update()
mw = body.matrix_world.copy()
co = np.array([mw @ v.co for v in body.data.vertices])
lo, hi = co.min(0), co.max(0)
s = 15.0 / (hi - lo).max()
centre = Vector(((lo + hi) / 2).tolist())
body.parent = None
body.data.transform(Matrix.Translation(-centre * s) @ Matrix.Diagonal((s, s, s, 1)) @ mw)
body.matrix_world = Matrix.Identity(4)
body.name = "Body"
bpy.context.view_layer.update()
V = np.array([v.co[:] for v in body.data.vertices])
GROUND = float(-V[:, 2].min())
print(f"RIG size {np.round(V.max(0) - V.min(0), 2)} ground_y {GROUND:.2f}")


def separate(src, name, test):
    """Move faces whose centroid passes test(c) into a new object; returns it (or None)."""
    bpy.ops.object.select_all(action="DESELECT")
    src.select_set(True)
    bpy.context.view_layer.objects.active = src
    bpy.ops.object.mode_set(mode="EDIT")
    bm = bmesh.from_edit_mesh(src.data)
    n = 0
    for f in bm.faces:
        c = f.calc_center_median()
        sel = bool(test(c, f))
        f.select = sel
        n += sel
    bmesh.update_edit_mesh(src.data)
    if n == 0:
        bpy.ops.object.mode_set(mode="OBJECT")
        return None
    bpy.ops.mesh.separate(type="SELECTED")
    bpy.ops.object.mode_set(mode="OBJECT")
    new = next(o for o in bpy.context.selected_objects if o is not src)
    new.name = name
    print(f"RIG {name}: {n} faces")
    return new


def bbox(ob):
    p = np.array([v.co[:] for v in ob.data.vertices])
    return p.min(0), p.max(0)


def reparent_at(ob, pivot_name, pivot):
    """Create an empty at `pivot`, give `ob` its origin there and make it the empty's child."""
    e = bpy.data.objects.new(pivot_name, None)
    scene.collection.objects.link(e)
    e.location = pivot
    ob.data.transform(Matrix.Translation(-pivot))
    ob.location = (0, 0, 0)
    ob.parent = e
    return e


# ---- loose parts ("islands") as a face attribute: the Tripo mesh is 263 separate shells -------------------------
_bm = bmesh.new()
_bm.from_mesh(body.data)
_bm.faces.ensure_lookup_table()
ISL_OF = np.full(len(_bm.faces), -1, np.int64)
_k = 0
for f in _bm.faces:
    if ISL_OF[f.index] >= 0:
        continue
    stack = [f]
    ISL_OF[f.index] = _k
    while stack:
        g = stack.pop()
        for e in g.edges:
            for h in e.link_faces:
                if ISL_OF[h.index] < 0:
                    ISL_OF[h.index] = _k
                    stack.append(h)
    _k += 1
_bm.free()
body.data.attributes.new("isl", "INT", "FACE").data.foreach_set("value", ISL_OF.astype(np.int32))
V0 = np.array([v.co[:] for v in body.data.vertices])
ISL = {}
for fi, poly in enumerate(body.data.polygons):
    ISL.setdefault(int(ISL_OF[fi]), set()).update(poly.vertices[:])
INFO = {}
for k, vs in ISL.items():
    P = V0[sorted(vs)]
    INFO[k] = {"lo": P.min(0), "hi": P.max(0), "c": (P.min(0) + P.max(0)) / 2, "P": P}
print(f"RIG islands {len(INFO)}")


_LAYER = [None]


def edit_layer(bm):
    _LAYER[0] = bm.faces.layers.int.get("isl")


def separate_islands(src, name, ids):
    ids = set(ids)
    bpy.ops.object.select_all(action="DESELECT")
    src.select_set(True)
    bpy.context.view_layer.objects.active = src
    bpy.ops.object.mode_set(mode="EDIT")
    bm = bmesh.from_edit_mesh(src.data)
    edit_layer(bm)
    n = 0
    for f in bm.faces:
        f.select = f[_LAYER[0]] in ids
        n += f.select
    bmesh.update_edit_mesh(src.data)
    if n == 0:
        bpy.ops.object.mode_set(mode="OBJECT")
        return None
    bpy.ops.mesh.separate(type="SELECTED")
    bpy.ops.object.mode_set(mode="OBJECT")
    new = next(o for o in bpy.context.selected_objects if o is not src)
    new.name = name
    print(f"RIG {name}: {n} faces from {len(ids)} islands")
    return new


def cut_separate(src, name, region, planes, keep):
    """Bisect the faces picked by region(c, f) with each plane (co, no), then separate those where keep(c) holds."""
    bpy.ops.object.select_all(action="DESELECT")
    src.select_set(True)
    bpy.context.view_layer.objects.active = src
    bpy.ops.object.mode_set(mode="EDIT")
    bm = bmesh.from_edit_mesh(src.data)
    edit_layer(bm)
    for co, no in planes:
        faces = [f for f in bm.faces if region(f.calc_center_median(), f)]
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector(co), plane_no=Vector(no).normalized(), dist=1e-5)
    n = 0
    for f in bm.faces:
        c = f.calc_center_median()
        f.select = bool(region(c, f) and keep(c))
        n += f.select
    bmesh.update_edit_mesh(src.data)
    if n == 0:
        bpy.ops.object.mode_set(mode="OBJECT")
        print(f"RIG {name}: nothing")
        return None
    bpy.ops.mesh.separate(type="SELECTED")
    bpy.ops.object.mode_set(mode="OBJECT")
    new = next(o for o in bpy.context.selected_objects if o is not src)
    new.name = name
    print(f"RIG {name}: {n} faces")
    return new


def three(v):
    """Blender (x, y, z) -> three.js (x, z, -y), for axes stored in extras."""
    return [round(float(v[0]), 5), round(float(v[2]), 5), round(float(-v[1]), 5)]


# ---- canopy: everything above the sill over the cockpit, cut straight along the sill and at both ends ----------
SILL, CX0, CX1, CHW = 0.14, -1.25, 3.25, 0.66
canopy = cut_separate(
    body, "Canopy",
    lambda c, f: CX0 - 0.4 < c.x < CX1 + 0.4 and abs(c.y) < CHW + 0.1 and c.z > SILL - 0.25,
    [((0, 0, SILL), (0, 0, 1)), ((CX0, 0, 0), (1, 0, 0)), ((CX1, 0, 0), (-1, 0, 0))],
    lambda c: CX0 < c.x < CX1 and abs(c.y) < CHW and c.z > SILL)
cl, ch = bbox(canopy)
hinge = reparent_at(canopy, "Hinge", Vector((cl[0] + 0.05, 0.0, cl[2] + 0.05)))
# a dark frame tube along the canopy's cut edge (hides the patchwork edge, reads as the canopy frame)
cme = canopy.data
edge_faces = {}
for poly in cme.polygons:
    for ek in poly.edge_keys:
        edge_faces[ek] = edge_faces.get(ek, 0) + 1
border = [ek for ek, n in edge_faces.items() if n == 1]
fr_me = bpy.data.meshes.new("CanopyFrameEdges")
fr_me.from_pydata([v.co[:] for v in cme.vertices], border, [])
fr = bpy.data.objects.new("CanopyFrame", fr_me)
scene.collection.objects.link(fr)
bpy.ops.object.select_all(action="DESELECT")
fr.select_set(True)
bpy.context.view_layer.objects.active = fr
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.delete_loose(use_verts=True, use_edges=False, use_faces=False)
bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.object.convert(target="CURVE")
fr.data.bevel_depth = 0.024
fr.data.bevel_resolution = 2
bpy.ops.object.convert(target="MESH")
frame_mat = bpy.data.materials.new("canopy_frame")
frame_mat.use_nodes = True
frame_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.05, 0.055, 0.06, 1)
frame_mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.45
frame_mat.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = 0.6
fr.data.materials.clear()
fr.data.materials.append(frame_mat)
fr.parent = hinge
print(f"RIG canopy frame from {len(border)} border edges")

# ---- landing gear: whole loose parts inside each gear's box (strut, fork, braces, axle, tyres) -------------------
GROUND_Z = float(V0[:, 2].min())
legs = {}
GEARS = (("GearNose", (2.75, 4.2), (-0.45, 0.45)), ("GearL", (-3.85, -2.55), (1.25, 2.25)), ("GearR", (-3.85, -2.55), (-2.25, -1.25)))
for name, (x0, x1), (y0, y1) in GEARS:
    cands = [k for k, I in INFO.items() if x0 <= I["c"][0] <= x1 and y0 <= I["c"][1] <= y1 and I["lo"][2] < -1.45 and I["hi"][2] < -0.85]
    if not cands:
        continue
    tires = [k for k in cands if INFO[k]["lo"][2] < GROUND_Z + 0.06
             and INFO[k]["hi"][0] - INFO[k]["lo"][0] > 0.35 and INFO[k]["hi"][2] - INFO[k]["lo"][2] > 0.35]
    tlo = np.min([INFO[k]["lo"] for k in tires], axis=0)
    thi = np.max([INFO[k]["hi"] for k in tires], axis=0)
    ax, az = (tlo[0] + thi[0]) / 2, (tlo[2] + thi[2]) / 2
    rad = max(thi[0] - tlo[0], thi[2] - tlo[2]) / 2
    tire_y = [INFO[k]["c"][1] for k in tires]
    spin = [k for k in cands
            if np.all(np.hypot(INFO[k]["P"][:, 0] - ax, INFO[k]["P"][:, 2] - az) <= rad + 0.03)
            and min(abs(INFO[k]["c"][1] - ty) for ty in tire_y) < 0.09]
    leg = separate_islands(body, name + "_mesh", cands)
    gl, gh = bbox(leg)
    pivot = Vector((ax, (gl[1] + gh[1]) / 2, gh[2]))
    e = reparent_at(leg, name, pivot)
    wheel = separate_islands(leg, name.replace("Gear", "Wheel") + "_mesh", spin)
    if wheel:
        wy = float(np.mean(tire_y))
        axle = Vector((ax, wy, az))
        wheel.data.transform(Matrix.Translation(-(axle - pivot)))
        we = bpy.data.objects.new(name.replace("Gear", "Wheel"), None)
        scene.collection.objects.link(we)
        we.location = axle - pivot
        we.parent = e
        wheel.parent = we
        wheel.location = (0, 0, 0)
        we["radius"] = float(rad)
        print(f"RIG {name}: {len(cands)} parts, {len(spin)} spin about axle ({ax:.2f}, {wy:.2f}, {az:.2f}) r {rad:.3f}")
    legs[name] = e

# ---- all-moving horizontal tails (stabilators): flat loose parts aft of the wing --------------------------------
surfaces = {}
for name, side in (("StabL", 1), ("StabR", -1)):
    ids = [k for k, I in INFO.items()
           if I["hi"][0] < -4.8 and I["hi"][2] < -0.3 and I["lo"][2] > -1.05 and I["hi"][2] - I["lo"][2] < 0.45
           and side * I["lo"][1] > 1.1 and side * I["hi"][1] > 1.1 and max(abs(I["lo"][1]), abs(I["hi"][1])) < 3.95]
    ob = separate_islands(body, name + "_mesh", ids)
    if not ob:
        continue
    lo, hi = bbox(ob)
    root_y = side * min(abs(lo[1]), abs(hi[1]))
    piv = reparent_at(ob, name, Vector((lo[0] + 0.62 * (hi[0] - lo[0]), root_y, (lo[2] + hi[2]) / 2)))
    piv["axis"] = three((0, 1, 0))          # spanwise: + rotation = trailing edge up
    surfaces[name] = piv

# ---- rudders: the aft strip of each canted fin, cut along a hinge line ------------------------------------------
for name, side in (("RudderL", 1), ("RudderR", -1)):
    ids = {k for k, I in INFO.items() if I["lo"][2] > -0.15 and I["hi"][2] > 2.0 and 1.0 < side * I["c"][1] < 2.2 and I["hi"][0] < -3.5}
    if not ids:
        continue
    P = np.concatenate([INFO[k]["P"] for k in ids])
    def te(z0, z1):
        sl = P[(P[:, 2] > z0) & (P[:, 2] < z1)]
        return sl[:, 0].min(), sl[:, 1].mean()
    xb, yb = te(0.55, 0.75)
    xt, yt = te(2.12, 2.32)
    P1 = np.array([xb + 0.62, yb, 0.65])
    P2 = np.array([xt + 0.42, yt, 2.22])
    h = (P2 - P1) / np.linalg.norm(P2 - P1)
    q = P - P.mean(0)
    fin_n = np.linalg.svd(q, full_matrices=False)[2][2]     # the fin's own normal (least-variance direction)
    N = np.cross(h, fin_n)
    N /= np.linalg.norm(N)
    if np.dot(np.array([xb, yb, 0.65]) - P1, N) < 0:
        N = -N
    ob = cut_separate(
        body, name + "_mesh",
        lambda c, f, ids=ids: f[_LAYER[0]] in ids,
        [(tuple(P1), tuple(N)), ((0, 0, 0.62), (0, 0, 1)), ((0, 0, 2.28), (0, 0, -1))],
        lambda c, P1=P1, N=N: np.dot(np.array(c[:]) - P1, N) > 0 and 0.62 < c.z < 2.28)
    if not ob:
        continue
    piv = reparent_at(ob, name, Vector(P1.tolist()))
    piv["axis"] = three(h)
    surfaces[name] = piv
    print(f"RIG {name} hinge {np.round(P1, 2)} -> {np.round(P2, 2)}")

# ---- flaperons: the wing's trailing-edge strip between the fuselage and the tip ---------------------------------
V1 = np.array([v.co[:] for v in body.data.vertices])
flat_ids = {k for k, I in INFO.items() if I["hi"][2] - I["lo"][2] < 0.55 and I["lo"][2] > -1.0 and I["hi"][2] < -0.4}
for name, side in (("FlapL", 1), ("FlapR", -1)):
    W = V1[(side * V1[:, 1] > 2.3) & (side * V1[:, 1] < 5.1) & (V1[:, 2] > -0.98) & (V1[:, 2] < -0.45) & (V1[:, 0] > -6.2) & (V1[:, 0] < -2.0)]
    bins = np.arange(2.5, 4.81, 0.2)
    pts = []
    for b in bins:
        sl = W[np.abs(side * W[:, 1] - b) < 0.1]
        if len(sl) > 3:
            pts.append((b, sl[:, 0].min()))
    pts = np.array(pts)
    slope, inter = np.polyfit(pts[:, 0], pts[:, 1] + 0.48, 1)        # hinge x = inter + slope * |y|
    y0, y1 = 2.5, 4.72
    H0 = np.array([inter + slope * y0, side * y0, -0.74])
    H1 = np.array([inter + slope * y1, side * y1, -0.74])
    d = (H1 - H0) / np.linalg.norm(H1 - H0)
    N = np.cross(d, np.array([0.0, 0.0, 1.0]))
    N /= np.linalg.norm(N)
    if N[0] > 0:
        N = -N                                                         # positive side = aft of the hinge
    ob = cut_separate(
        body, name + "_mesh",
        lambda c, f, side=side: f[_LAYER[0]] in flat_ids and 2.2 < side * c.y < 5.0 and -6.2 < c.x < -2.0,
        [(tuple(H0), tuple(N)), ((0, side * y0, 0), (0, side, 0)), ((0, side * y1, 0), (0, -side, 0))],
        lambda c, H0=H0, N=N, side=side: np.dot(np.array(c[:]) - H0, N) > 0 and y0 < side * c.y < y1)
    if not ob:
        continue
    piv = reparent_at(ob, name, Vector(((H0 + H1) / 2).tolist()))
    piv["axis"] = three(d * side)           # + rotation = trailing edge down on both sides
    surfaces[name] = piv
    print(f"RIG {name} hinge x {H0[0]:.2f}..{H1[0]:.2f}")

# cockpit tub + seat (seen when the canopy opens)
dark = bpy.data.materials.new("cockpit")
dark.use_nodes = True
dark.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.03, 0.035, 0.04, 1)
dark.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.8
bm = bmesh.new()
# sized from the canopy so nothing pokes through it: the tub stays below the sill, the seat well under the glass
sill, top = cl[2], ch[2]
x0, x1 = cl[0] + 0.35, ch[0] - 0.7
xs = cl[0] + 0.3 * (ch[0] - cl[0])                      # seat a third of the way forward, where the bubble is tall
rise = top - sill
print(f"RIG canopy x {cl[0]:.2f}..{ch[0]:.2f} sill {sill:.2f} top {top:.2f}")
for c, sz in ((((x0 + x1) / 2, 0.0, sill - 0.28), (x1 - x0, 0.8, 0.5)),
              ((xs, 0.0, sill - 0.2 + 0.3 * rise), (0.6, 0.5, 0.4 + 0.6 * rise)),
              ((xs - 0.24, 0.0, sill + 0.48 * rise), (0.2, 0.42, 0.36 * rise))):
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation(c) @ Matrix.Diagonal((*sz, 1)))
tub_me = bpy.data.meshes.new("Cockpit")
bm.to_mesh(tub_me)
bm.free()
tub_me.materials.append(dark)
tub = bpy.data.objects.new("Cockpit", tub_me)
scene.collection.objects.link(tub)

# nozzles: the rear-most ring of vertices, split into the two engines by lateral position
V = np.array([v.co[:] for v in body.data.vertices])
rear = V[(V[:, 0] < -6.85) & (V[:, 2] > -1.15) & (V[:, 2] < -0.3) & (np.abs(V[:, 1]) < 1.9)]
# 1D k-means on the lateral position: left engine, tail cone, right engine; the outer two are the nozzles
ks = np.array([rear[:, 1].min(), np.median(rear[:, 1]), rear[:, 1].max()])
for _ in range(30):
    lab = np.argmin(np.abs(rear[:, 1][:, None] - ks[None, :]), axis=1)
    ks = np.array([rear[lab == k, 1].mean() if np.any(lab == k) else ks[k] for k in range(3)])
order = np.argsort(ks)
centres = []
for k in (order[0], order[-1]):
    sel = rear[lab == k]
    centres.append((float(sel[:, 0].min()), float(sel[:, 1].mean()), float(sel[:, 2].mean()), len(sel)))
print("RIG lateral clusters", np.round(np.sort(ks), 2))
engines = centres
for name, c in zip(("NozzleR", "NozzleL"), engines):
    e = bpy.data.objects.new(name, None)
    scene.collection.objects.link(e)
    e.location = (c[0] - 0.05, c[1], c[2])
    print(f"RIG {name} at x {c[0]:.2f} y {c[1]:.2f} z {c[2]:.2f} (n={c[3]})")

root = bpy.data.objects.new("JetRig", None)
scene.collection.objects.link(root)
root["jet_rig"] = 1
root["ground_y"] = GROUND
for o in list(scene.objects):
    if o is not root and o.parent is None and (o.type == "MESH" or o.name.startswith(("Hinge", "Gear", "Nozzle", "Stab", "Rudder", "Flap"))):
        o.parent = root
for o in list(scene.objects):
    if o.type == "EMPTY" and o is not root and not o.name.startswith(("Hinge", "Gear", "Wheel", "Nozzle", "JetRig", "Stab", "Rudder", "Flap")):
        bpy.data.objects.remove(o)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=args.out, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
                          export_extras=True, export_image_format="WEBP", export_image_quality=88,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
print(f"RESULT jet-rig kb={Path(args.out).stat().st_size // 1024} legs={sorted(legs)} surfaces={sorted(surfaces)} ground_y={GROUND:.2f}")
