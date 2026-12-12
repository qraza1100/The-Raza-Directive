"""Terrain for the airbase: a 40 km heightmap mesh with golden-hour lighting baked in, plus near pines for three.js.

    blender --background --factory-startup --python-exit-code 1 --python environment_build.py -- \
        [--res 4096] [--samples 48] [--out build/env]

Needs build/env/sky.json from sky_build.py (same sun, same sky). Writes:
  terrain.glb   unlit-ready terrain (extras cp_unlit): baked radiance in its base colour, sun-consistent with the app
  pine.glb      a ~56-triangle pine (needles + trunk) for InstancedMesh
  trees.json    near pines [x, y, z, yaw, scale] in three.js coordinates
The grid is sinh-spaced (about 6 m at the base, ~700 m at the edge) and its UVs follow grid index, so texture detail
follows mesh detail. Terrain faces inside the hangar volume are removed; the portal and the apron cover the hole.
"""

import argparse
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import terrain_fn as tf  # noqa: E402
import sky_world  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--out", default=str(HERE / "build" / "env"))
ap.add_argument("--res", type=int, default=4096)
ap.add_argument("--samples", type=int, default=48)
ap.add_argument("--grid", type=int, default=300)
ap.add_argument("--near-trees", type=int, default=1500)
args = ap.parse_args(argv)
OUT = Path(args.out)
SKY = json.loads((OUT / "sky.json").read_text())
SUN_STRENGTH = 3.0
SUN_COLOR = (1.0, 0.86, 0.70)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---- heightmap grid ----------------------------------------------------------------------------------------------------
N, A, EXT, CX, CZ = args.grid, 5.5, 20000.0, 0.0, 150.0
t = np.linspace(-1, 1, N)
s = np.sinh(A * t) / np.sinh(A)
xs, zs = CX + EXT * s, CZ + EXT * s
X, Z = np.meshgrid(xs, zs)                               # rows = z, cols = x
Hh = tf.height(X, Z)
dhdz, dhdx = np.gradient(Hh, zs, xs)
nrm = np.dstack([-dhdx, np.ones_like(Hh), -dhdz])
nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
slope = 1 - nrm[..., 1]
forest = tf.forest_mask(X, Z, Hh, slope)
print(f"grid {N}x{N}: centre spacing {xs[N // 2 + 1] - xs[N // 2]:.1f} m, edge {xs[1] - xs[0]:.0f} m, "
      f"height {Hh.min():.0f}..{Hh.max():.0f}")

verts = np.dstack([X, -Z, Hh]).reshape(-1, 3)
idx = np.arange(N * N).reshape(N, N)
quads = np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], axis=-1).reshape(-1, 4)   # CCW from above (rows run toward -y)
# drop faces inside the hangar volume (x +-23.5, y < 24.5, z -31..30): the portal and apron cover the hole
cx_ = (X[:-1, :-1] + X[1:, 1:]) / 2
cz_ = (Z[:-1, :-1] + Z[1:, 1:]) / 2
ch_ = np.minimum.reduce([Hh[:-1, :-1], Hh[:-1, 1:], Hh[1:, 1:], Hh[1:, :-1]])
inside = (np.abs(cx_) < 23.5 + 4) & (cz_ > -31) & (cz_ < 30) & (ch_ < 24.5)
keep = ~inside.reshape(-1)
quads = quads[keep]
me = bpy.data.meshes.new("Terrain")
me.from_pydata(verts.tolist(), [], quads.tolist())
me.update()
uv = me.uv_layers.new(name="UVMap")
U = np.dstack(np.meshgrid(np.linspace(0, 1, N), np.linspace(1, 0, N))).reshape(-1, 2)    # row 0 (z min) at v = 1
loop_v = np.empty(len(me.loops), np.int64)
me.loops.foreach_get("vertex_index", loop_v)
uv.data.foreach_set("uv", U[loop_v].ravel())
fcol = me.color_attributes.new("forest", "BYTE_COLOR", "POINT")
fc = np.ones((N * N, 4), np.float32)
fc[:, 0] = forest.reshape(-1)
fcol.data.foreach_set("color", fc.ravel())
terrain = bpy.data.objects.new("Terrain", me)
scene.collection.objects.link(terrain)
terrain["cp_unlit"] = 1

bpy.context.view_layer.objects.active = terrain
terrain.select_set(True)
dec = terrain.modifiers.new("dec", "DECIMATE")
dec.ratio = 0.4
bpy.ops.object.modifier_apply(modifier="dec")
print(f"terrain tris after decimate: {sum(len(p.vertices) - 2 for p in terrain.data.polygons)}")

# ---- procedural terrain material (baked) -------------------------------------------------------------------------------
mat = bpy.data.materials.new("terrain_proc")
mat.use_nodes = True
nt = mat.node_tree
n, l = nt.nodes, nt.links
bsdf = n["Principled BSDF"]
geo = n.new("ShaderNodeNewGeometry")
pos = n.new("ShaderNodeSeparateXYZ")
l.new(geo.outputs["Position"], pos.inputs[0])
nz = n.new("ShaderNodeSeparateXYZ")
l.new(geo.outputs["Normal"], nz.inputs[0])


def M(op, a, b=None):
    m = n.new("ShaderNodeMath")
    m.operation = op
    for sck, v in zip(m.inputs, (a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            sck.default_value = v
        else:
            l.new(v, sck)
    return m.outputs[0]


def SS(e0, e1, v):
    r = n.new("ShaderNodeMapRange")
    r.interpolation_type = "SMOOTHSTEP"
    r.inputs["From Min"].default_value, r.inputs["From Max"].default_value = e0, e1
    if isinstance(v, (int, float)):
        r.inputs["Value"].default_value = v
    else:
        l.new(v, r.inputs["Value"])
    return r.outputs["Result"]


def noise(scale, detail=6.0, rough=0.55, vec=None):
    t_ = n.new("ShaderNodeTexNoise")
    t_.inputs["Scale"].default_value = scale
    t_.inputs["Detail"].default_value = detail
    t_.inputs["Roughness"].default_value = rough
    l.new(vec or geo.outputs["Position"], t_.inputs["Vector"])
    return t_.outputs["Fac"]


def mix(a, b, fac):
    m = n.new("ShaderNodeMix")
    m.data_type = "RGBA"
    rg = [x for x in m.inputs if x.type == "RGBA"]
    fi = next(x for x in m.inputs if x.name == "Factor" and x.type == "VALUE")
    for sck, v in ((fi, fac), (rg[0], a), (rg[1], b)):
        if isinstance(v, tuple):
            sck.default_value = v
        elif isinstance(v, (int, float)):
            sck.default_value = v
        else:
            l.new(v, sck)
    return next(x for x in m.outputs if x.type == "RGBA")


h = pos.outputs["Z"]
slope_v = M("SUBTRACT", 1.0, nz.outputs["Z"])
n_big = noise(0.0035, 6)
n_mid = noise(0.03, 6)
n_fine = noise(0.35, 4)
# rock: dark and light granite with strata, cracks darker
strata = n.new("ShaderNodeTexWave")
strata.wave_type = "BANDS"
strata.bands_direction = "Z"
strata.inputs["Scale"].default_value = 0.004
strata.inputs["Distortion"].default_value = 6.0
l.new(geo.outputs["Position"], strata.inputs["Vector"])
rock = mix((0.075, 0.07, 0.065, 1), (0.27, 0.26, 0.24, 1), SS(0.35, 0.7, n_mid))
rock = mix(rock, (0.18, 0.165, 0.15, 1), M("MULTIPLY", strata.outputs["Fac"], 0.35))
scree = (0.21, 0.2, 0.185, 1)
# meadow / dry grass on the valley floor and gentle low slopes
grass = mix((0.05, 0.068, 0.026, 1), (0.13, 0.115, 0.06, 1), SS(0.4, 0.65, n_mid))
grass_amt = M("MULTIPLY", SS(0.3, 0.16, slope_v), SS(1300, 800, h))   # rock shows on moderate slopes
# forest canopy from the vertex attribute (same mask that places the pines)
fattr = n.new("ShaderNodeVertexColor")
fattr.layer_name = "forest"
fsep = n.new("ShaderNodeSeparateColor")
l.new(fattr.outputs["Color"], fsep.inputs[0])
canopy = mix((0.018, 0.032, 0.018, 1), (0.045, 0.07, 0.035, 1), n_fine)
forest_amt = M("MULTIPLY", SS(0.15, 0.55, fsep.outputs["Red"]), 0.95)
# snow: above a noisy snowline, mostly on gentler slopes, patchy higher on steep faces
snowline = M("ADD", M("MULTIPLY", n_big, 700.0), 1250.0)
above = M("SUBTRACT", h, snowline)
snow_flat = M("MULTIPLY", SS(-120, 160, above), SS(0.55, 0.3, slope_v))
snow_steep = M("MULTIPLY", SS(350, 900, above), 0.55)
snow_amt = M("MINIMUM", M("ADD", snow_flat, snow_steep), 1.0)
snow_amt = M("MULTIPLY", snow_amt, SS(0.25, 0.55, n_fine))
snow_amt = M("MINIMUM", M("ADD", snow_amt, M("MULTIPLY", SS(400, 700, above), SS(0.6, 0.35, slope_v))), 1.0)
col = mix(rock, scree, M("MULTIPLY", SS(0.35, 0.55, slope_v), SS(0.65, 0.35, slope_v)))
col = mix(col, grass, grass_amt)
col = mix(col, canopy, M("MULTIPLY", forest_amt, M("SUBTRACT", 1.0, snow_amt)))
col = mix(col, (0.78, 0.81, 0.86, 1), snow_amt)
l.new(col, bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 0.92
bump = n.new("ShaderNodeBump")
bump.inputs["Strength"].default_value = 0.55
bump.inputs["Distance"].default_value = 3.0
l.new(M("ADD", M("MULTIPLY", noise(0.12, 6), 1.0), M("MULTIPLY", n_fine, 0.4)), bump.inputs["Height"])
l.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
terrain.data.materials.append(mat)

# ---- pines ------------------------------------------------------------------------------------------------------------------
def build_pine():
    bm = bmesh.new()
    needles = bpy.data.materials.new("pine_needles")
    needles.use_nodes = True
    nb = needles.node_tree.nodes["Principled BSDF"]
    nb.inputs["Base Color"].default_value = (0.028, 0.052, 0.03, 1)
    nb.inputs["Roughness"].default_value = 0.92
    trunk = bpy.data.materials.new("pine_trunk")
    trunk.use_nodes = True
    tb = trunk.node_tree.nodes["Principled BSDF"]
    tb.inputs["Base Color"].default_value = (0.09, 0.06, 0.04, 1)
    tb.inputs["Roughness"].default_value = 0.95
    from mathutils import Matrix
    r = bmesh.ops.create_cone(bm, cap_ends=False, segments=5, radius1=0.28, radius2=0.12, depth=4.0,
                              matrix=Matrix.Translation((0, 0, 2.0)))
    for f in {f for v in r["verts"] for f in v.link_faces}:
        f.material_index = 1
    for z0, z1, rad in ((2.5, 8.5, 2.6), (5.8, 12.0, 1.9), (9.2, 16.0, 1.15)):
        r = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=7, radius1=rad, radius2=0.0,
                                  depth=z1 - z0, matrix=Matrix.Translation((0, 0, (z0 + z1) / 2)))
        for f in {f for v in r["verts"] for f in v.link_faces}:
            f.material_index = 0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me_ = bpy.data.meshes.new("Pine")
    bm.to_mesh(me_)
    bm.free()
    me_.materials.append(needles)
    me_.materials.append(trunk)
    ob = bpy.data.objects.new("Pine", me_)
    scene.collection.objects.link(ob)
    return ob


pine = build_pine()
rng = np.random.default_rng(7)
pts = []
for (r0, r1, spacing) in ((0, 2200, 13.0), (2200, 7000, 30.0)):
    g = np.arange(-r1, r1, spacing)
    gx, gz = np.meshgrid(g, g)
    gx = gx + rng.uniform(-0.45, 0.45, gx.shape) * spacing + CX
    gz = gz + rng.uniform(-0.45, 0.45, gz.shape) * spacing + 300.0
    dist = np.hypot(gx - CX, gz - 300.0)
    sel = (dist >= r0) & (dist < r1)
    gx, gz = gx[sel], gz[sel]
    hh = tf.height(gx, gz)
    e = 2.0
    sx_ = (tf.height(gx + e, gz) - tf.height(gx - e, gz)) / (2 * e)
    sz_ = (tf.height(gx, gz + e) - tf.height(gx, gz - e)) / (2 * e)
    ny = 1 / np.sqrt(1 + sx_ ** 2 + sz_ ** 2)
    fm = tf.forest_mask(gx, gz, hh, 1 - ny)
    acc = rng.uniform(0, 1, gx.shape) < fm * 0.85
    for x_, z_, h_ in zip(gx[acc], gz[acc], hh[acc]):
        pts.append((x_, h_, z_, rng.uniform(0, 2 * np.pi), rng.uniform(0.65, 1.35)))
pts = np.array(pts)
print(f"pines: {len(pts)}")

pm = bpy.data.meshes.new("PinePoints")
pm.from_pydata([(p[0], -p[2], p[1] - 0.4) for p in pts], [], [])
for nm_, col_ in (("yaw", 3), ("scale", 4)):
    at = pm.attributes.new(nm_, "FLOAT", "POINT")
    at.data.foreach_set("value", pts[:, col_].astype(np.float32))
pobj = bpy.data.objects.new("PineInstances", pm)
scene.collection.objects.link(pobj)
ng = bpy.data.node_groups.new("scatter", "GeometryNodeTree")
ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
gn, gl = ng.nodes, ng.links
gin, gout = gn.new("NodeGroupInput"), gn.new("NodeGroupOutput")
iop = gn.new("GeometryNodeInstanceOnPoints")
oi = gn.new("GeometryNodeObjectInfo")
oi.inputs["Object"].default_value = pine
yaw = gn.new("GeometryNodeInputNamedAttribute")
yaw.data_type = "FLOAT"
yaw.inputs["Name"].default_value = "yaw"
sca = gn.new("GeometryNodeInputNamedAttribute")
sca.data_type = "FLOAT"
sca.inputs["Name"].default_value = "scale"
rot = gn.new("ShaderNodeCombineXYZ")
gl.new(next(o for o in yaw.outputs if o.enabled and o.type == "VALUE"), rot.inputs["Z"])
gl.new(gin.outputs[0], iop.inputs["Points"])
gl.new(oi.outputs["Geometry"], iop.inputs["Instance"])
gl.new(rot.outputs[0], iop.inputs["Rotation"])
gl.new(next(o for o in sca.outputs if o.enabled and o.type == "VALUE"), iop.inputs["Scale"])
gl.new(iop.outputs["Instances"], gout.inputs[0])
mod = pobj.modifiers.new("scatter", "NODES")
mod.node_group = ng
pine.hide_render = True

# ---- light: the same sun and sky as the app --------------------------------------------------------------------------------
world = sky_world.build_world("sky", math.radians(SKY["sun_rotation_deg"]), clouds=True, sun_disc=False,
                              strength=SKY["strength"], halo=False)
scene.world = world
sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
sun.data.energy = SUN_STRENGTH
sun.data.color = SUN_COLOR
sun.data.angle = math.radians(1.2)
sd = tf.sun_dir()
travel = Vector((-sd[0], sd[2], -sd[1]))                 # three -> Blender, pointing away from the sun
sun.rotation_euler = Vector((0, 0, -1)).rotation_difference(travel).to_euler()
scene.collection.objects.link(sun)

# ---- bake the diffuse radiance ------------------------------------------------------------------------------------------------
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = args.samples
scene.cycles.max_bounces = 6
scene.cycles.diffuse_bounces = 4     # colour bleeding into shadows (Metro guide)
scene.render.bake.margin = 4
scene.render.bake.target = "IMAGE_TEXTURES"
scene.render.bake.use_pass_direct = True
scene.render.bake.use_pass_indirect = True
scene.render.bake.use_pass_color = True
raw = bpy.data.images.new("terrain_raw", args.res, args.res, alpha=False, float_buffer=True)
raw.colorspace_settings.name = "Linear Rec.709"
tnode = nt.nodes.new("ShaderNodeTexImage")
tnode.image = raw
nt.nodes.active = tnode
bpy.ops.object.select_all(action="DESELECT")
terrain.select_set(True)
bpy.context.view_layer.objects.active = terrain
bpy.ops.object.bake(type="DIFFUSE")
# float radiance -> light 3x3 denoise -> x BAKE_SCALE (keeps sunlit snow under 1.0) -> 8-bit sRGB
BAKE_SCALE = 0.55
R = args.res
px = np.empty(R * R * 4, np.float32)
raw.pixels.foreach_get(px)
px = px.reshape(R, R, 4)[..., :3]
k = np.array([1, 2, 1], np.float32) / 4
blur = px.copy()
for ax in (0, 1):
    blur = (np.roll(blur, 1, ax) * k[0] + blur * k[1] + np.roll(blur, -1, ax) * k[2])
px = 0.45 * px + 0.55 * blur
lin = np.clip(px * BAKE_SCALE, 0, 1)
srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)
img = bpy.data.images.new("terrain_lit", R, R, alpha=False)
img.colorspace_settings.name = "sRGB"
rgba = np.ones((R, R, 4), np.float32)
rgba[..., :3] = srgb
img.pixels.foreach_set(rgba.ravel())
img.filepath_raw = str(OUT / "terrain_lit.png")
img.file_format = "PNG"
img.save()
print(f"baked terrain (p99 radiance {np.percentile(px, 99):.2f}, clipped {(px * BAKE_SCALE > 1).mean() * 100:.2f}%)")

# ---- export ------------------------------------------------------------------------------------------------------------------------
out_mat = bpy.data.materials.new("terrain_baked")
out_mat.use_nodes = True
ob_ = out_mat.node_tree.nodes["Principled BSDF"]
it = out_mat.node_tree.nodes.new("ShaderNodeTexImage")
it.image = img
out_mat.node_tree.links.new(it.outputs["Color"], ob_.inputs["Base Color"])
ob_.inputs["Roughness"].default_value = 1.0
terrain.data.materials.clear()
terrain.data.materials.append(out_mat)
terrain.data.color_attributes.remove(terrain.data.color_attributes["forest"])
bpy.ops.object.select_all(action="DESELECT")
terrain.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT / "terrain.glb"), export_format="GLB", use_selection=True,
                          export_apply=True, export_yup=True, export_extras=True, export_image_format="WEBP",
                          export_image_quality=86, export_normals=False, export_vertex_color="NONE",
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                          export_draco_position_quantization=18, export_draco_texcoord_quantization=16)
bpy.ops.object.select_all(action="DESELECT")
pine.hide_render = False
pine.location = (0, 0, 0)
pine.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT / "pine.glb"), export_format="GLB", use_selection=True,
                          export_apply=True, export_yup=True, export_draco_mesh_compression_enable=False)

# near pines for three.js: closest to the base first, off the airfield, capped
d_base = np.hypot(pts[:, 0], pts[:, 2] - 250.0)
near = pts[np.argsort(d_base)]
near = near[np.hypot(near[:, 0], near[:, 2] - 250.0) < 1800][: args.near_trees]
(OUT / "trees.json").write_text(json.dumps([[round(float(v), 2) for v in p] for p in near]))
(OUT / "terrain.json").write_text(json.dumps({"bake_scale": BAKE_SCALE, "sun_strength": SUN_STRENGTH, "sun_color": SUN_COLOR}))
tris = sum(len(p.vertices) - 2 for p in terrain.data.polygons)
print(f"RESULT terrain tris={tris} pines_total={len(pts)} pines_near={len(near)} "
      f"glb_kb={(OUT / 'terrain.glb').stat().st_size // 1024}")
