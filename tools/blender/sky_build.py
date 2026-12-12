"""Golden-hour sky for the airbase: Blender Nishita + procedural clouds, exported in three.js's equirect layout.

    blender --background --factory-startup --python-exit-code 1 --python sky_build.py -- [--out build/env]

Writes sky_env.hdr (1024x512, linear radiance, for PMREM lighting), sky_bg.png (4096x2048, linear radiance x BG_SCALE
in 8 bits; the app sets scene.backgroundIntensity = 1 / BG_SCALE) and sky.json (sun direction, scales).
The world shader lives in sky_world.py so the terrain bake lights with exactly this sky.
Blender's panorama and Nishita-azimuth conventions are measured with probe renders, not assumed.
"""

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import terrain_fn as tf  # noqa: E402
import sky_world  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--out", default=str(HERE / "build" / "env"))
ap.add_argument("--width", type=int, default=4096)
args = ap.parse_args(argv)
OUT = Path(args.out)
OUT.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.render.image_settings.file_format = "OPEN_EXR"
scene.render.film_transparent = False
scene.view_settings.view_transform = "Standard"

cam = bpy.data.objects.new("pano", bpy.data.cameras.new("pano"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.type = "PANO"
cam.data.panorama_type = "EQUIRECTANGULAR"
cam.rotation_euler = (math.radians(90), 0, 0)
cam.location = (0, 0, 60)


def render(w, h, samples, path):
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.resolution_percentage = 100
    scene.cycles.samples = samples
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(str(path), check_existing=False)
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(h, w, 4)[::-1, :, :3]          # row 0 = top


# ---- probe 1: which pixel sees which Blender direction --------------------------------------------------------------
probe_world = bpy.data.worlds.new("probe")
probe_world.use_nodes = True
probe_world.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
scene.world = probe_world
markers = []
for name, d, col in (("px", (1, 0, 0), (1, 0, 0)), ("py", (0, 1, 0), (0, 1, 0))):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=60, location=(d[0] * 1000, d[1] * 1000, 60 + d[2] * 1000))
    ob = bpy.context.active_object
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.remove(nt.nodes["Principled BSDF"])
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*col, 1)
    em.inputs["Strength"].default_value = 10
    nt.links.new(em.outputs[0], nt.nodes["Material Output"].inputs["Surface"])
    ob.data.materials.append(m)
    markers.append(ob)
PW, PH = 360, 180
a = render(PW, PH, 4, OUT / "_probe1.exr")


def centroid(mask):
    ys, xs = np.nonzero(mask)
    # azimuth wraps: use circular mean on u
    ang = xs / PW * 2 * np.pi
    u = (math.atan2(np.sin(ang).mean(), np.cos(ang).mean()) / (2 * np.pi)) % 1.0
    return u, ys.mean() / PH


u_x, v_x = centroid(a[..., 0] > 1.0)
u_y, v_y = centroid(a[..., 1] > 1.0)
# blender azimuth beta = atan2(y, x); u = (u0 + sgn * beta / 2pi) mod 1
d = ((u_y - u_x + 0.5) % 1.0) - 0.5                 # +-0.25 for a quarter turn
sgn = 1.0 if d > 0 else -1.0
u0 = u_x
print(f"PROBE panorama: +X at u={u_x:.3f} v={v_x:.3f}, +Y at u={u_y:.3f}; sign {sgn:+.0f}")
for ob in markers:
    bpy.data.objects.remove(ob)


def blender_dir_to_uv(dx, dy, dz):
    beta = np.arctan2(dy, dx)
    u = (u0 + sgn * beta / (2 * np.pi)) % 1.0
    v = 0.5 - np.arcsin(np.clip(dz, -1, 1)) / np.pi      # from top
    return u, v


# ---- probe 2: where Nishita puts its sun for two rotations ------------------------------------------------------------
def nishita_sun_az(rot_deg):
    w = sky_world.build_world("probe_sky", sun_rotation=math.radians(rot_deg), clouds=False, sun_disc=True, halo=False)
    scene.world = w
    img = render(PW, PH, 4, OUT / "_probe2.exr")
    lum = img.sum(2)
    yy, xx = np.unravel_index(np.argmax(lum), lum.shape)
    u = (xx + 0.5) / PW
    beta = ((u - u0) % 1.0) * 2 * np.pi * sgn           # inverse of blender_dir_to_uv
    return math.degrees(beta) % 360, (yy + 0.5) / PH


az0, v0 = nishita_sun_az(0)
az90, _ = nishita_sun_az(90)
step = ((az90 - az0 + 180) % 360) - 180
k = 1.0 if step > 0 else -1.0
assert abs(abs(step) - 90) < 6, f"sky azimuth did not turn 90 degrees: {az0:.1f} -> {az90:.1f}"
s3 = tf.sun_dir()                                        # three.js
sB = np.array([s3[0], -s3[2], s3[1]])                    # Blender
want = math.degrees(math.atan2(sB[1], sB[0])) % 360
rot = ((want - az0) * k) % 360
print(f"PROBE nishita: rot0 -> az {az0:.1f} (elev row {v0:.3f}), rot90 -> az {az90:.1f}; k {k:+.0f}; "
      f"want az {want:.1f} -> sun_rotation {rot:.1f}")

# ---- final sky ----------------------------------------------------------------------------------------------------------
world = sky_world.build_world("sky", sun_rotation=math.radians(rot), clouds=True, sun_disc=False)
scene.world = world
# calibrate: zenith radiance ~0.30 against a sun of strength 3 (golden-hour sky/sun ratio)
cal = render(64, 32, 8, OUT / "_cal.exr")
zen = float(cal[:3].mean())
STRENGTH = 0.26 / max(zen, 1e-6)   # hazier, moodier (Metro Taiga)
world.node_tree.nodes["BG"].inputs["Strength"].default_value = STRENGTH
print(f"CAL zenith {zen:.3f} -> strength {STRENGTH:.4f}")
check = render(PW, PH, 4, OUT / "_probe3.exr")
yy, xx = np.unravel_index(np.argmax(check.sum(2)), check.shape[:2])
u_s, v_s = blender_dir_to_uv(*sB)
print(f"CHECK glow max at u={(xx + .5) / PW:.3f} v={(yy + .5) / PH:.3f}; expected sun u={u_s:.3f} v={v_s:.3f}")

W, H = args.width, args.width // 2
full = render(W, H, 16, OUT / "_sky_full.exr")


def to_three(img, w, h):
    """Resample a Blender equirect into three.js layout: u = atan2(z, x)/2pi + 0.5, v from top = 0.5 - asin(y)/pi."""
    uu = (np.arange(w) + 0.5) / w
    vv = (np.arange(h) + 0.5) / h
    U, Vv = np.meshgrid(uu, vv)
    phi = (U - 0.5) * 2 * np.pi
    lat = (0.5 - Vv) * np.pi
    x3, y3, z3 = np.cos(lat) * np.cos(phi), np.sin(lat), np.cos(lat) * np.sin(phi)
    ub, vb = blender_dir_to_uv(x3, -z3, y3)
    sh, sw = img.shape[:2]
    fx, fy = ub * sw - 0.5, vb * sh - 0.5
    x0 = np.floor(fx).astype(int)
    y0 = np.clip(np.floor(fy).astype(int), 0, sh - 2)
    tx, ty = (fx - x0)[..., None], np.clip(fy - y0, 0, 1)[..., None]
    x0 %= sw
    x1 = (x0 + 1) % sw
    c = (img[y0, x0] * (1 - tx) + img[y0, x1] * tx) * (1 - ty) + (img[y0 + 1, x0] * (1 - tx) + img[y0 + 1, x1] * tx) * ty
    return c


sky3 = to_three(full, W, H)
env = to_three(full, 1024, 512)

# HDR env (Blender writes Radiance .hdr)
def save_image(arr, path, fmt, colorspace):
    h, w = arr.shape[:2]
    img = bpy.data.images.new(path.stem, w, h, alpha=False, float_buffer=(fmt == "HDR"))
    img.colorspace_settings.name = colorspace
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = arr[::-1]                              # back to bottom-up rows
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = str(path)
    img.file_format = fmt
    img.save()


save_image(env, OUT / "sky_env.hdr", "HDR", "Linear Rec.709")
BG_SCALE = float(0.8 / np.percentile(sky3, 99.5))       # keep all but the sun's core under 1.0
lin = np.clip(sky3 * BG_SCALE, 0, 1)
srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)
save_image(srgb, OUT / "sky_bg.png", "PNG", "sRGB")
info = {"sun_dir": [float(v) for v in s3], "sun_rotation_deg": rot, "bg_scale": BG_SCALE, "strength": STRENGTH,
        "sun_azimuth": tf.SUN_AZIMUTH, "sun_elevation": tf.SUN_ELEVATION,
        "zenith_radiance": float(sky3[2, :, :].mean()), "horizon_radiance": float(sky3[H // 2 - 4, :, :].mean())}
(OUT / "sky.json").write_text(json.dumps(info, indent=2))
prev = np.clip(sky3 * BG_SCALE * 1.4, 0, 1) ** (1 / 2.2)
save_image(prev[::4, ::4] if W > 2048 else prev, OUT / "sky_preview.png", "PNG", "Non-Color")
for f in OUT.glob("_*.exr"):
    f.unlink()
print("RESULT sky", json.dumps(info))
