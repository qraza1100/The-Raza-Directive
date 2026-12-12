"""World shader shared by sky_build.py and environment_build.py: physical sky + clouds + sun halo + dim ground."""

import math
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).parent))
import terrain_fn as tf  # noqa: E402


def sun_blender():
    s = tf.sun_dir()
    return (float(s[0]), float(-s[2]), float(s[1]))


def build_world(name, sun_rotation, clouds=True, sun_disc=False, strength=1.0, ground=0.05, halo=True):
    w = bpy.data.worlds.new(name)
    w.use_nodes = True
    nt = w.node_tree
    n, l = nt.nodes, nt.links
    for node in list(n):
        n.remove(node)
    out = n.new("ShaderNodeOutputWorld")
    bg = n.new("ShaderNodeBackground")
    bg.name = "BG"
    bg.inputs["Strength"].default_value = strength
    l.new(bg.outputs[0], out.inputs["Surface"])

    sky = n.new("ShaderNodeTexSky")
    types = [i.identifier for i in sky.bl_rna.properties["sky_type"].enum_items]
    for pref in ("NISHITA", "SINGLE_SCATTERING", "MULTIPLE_SCATTERING"):
        if pref in types:
            sky.sky_type = pref
            break
    for attr, val in (("sun_disc", sun_disc), ("sun_elevation", math.radians(tf.SUN_ELEVATION)),
                      ("sun_rotation", sun_rotation), ("altitude", 900.0), ("air_density", 1.8),
                      ("dust_density", 2.2), ("aerosol_density", 2.2), ("ozone_density", 1.5),
                      ("sun_size", math.radians(0.7)), ("sun_intensity", 1.0)):
        if hasattr(sky, attr):
            try:
                setattr(sky, attr, val)
            except (TypeError, AttributeError):
                pass

    tc = n.new("ShaderNodeTexCoord")
    sep = n.new("ShaderNodeSeparateXYZ")
    l.new(tc.outputs["Generated"], sep.inputs[0])
    sunv = n.new("ShaderNodeCombineXYZ")
    sb = sun_blender()
    for i, k in enumerate("XYZ"):
        sunv.inputs[k].default_value = sb[i]
    dot = n.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    l.new(tc.outputs["Generated"], dot.inputs[0])
    l.new(sunv.outputs[0], dot.inputs[1])
    cosang = n.new("ShaderNodeMath")
    cosang.operation = "MAXIMUM"
    cosang.inputs[1].default_value = 0.0
    l.new(dot.outputs["Value"], cosang.inputs[0])

    def powr(src, e):
        p = n.new("ShaderNodeMath")
        p.operation = "POWER"
        l.new(src, p.inputs[0])
        p.inputs[1].default_value = e
        return p.outputs[0]

    lum = n.new("ShaderNodeRGBToBW")
    l.new(sky.outputs["Color"], lum.inputs[0])
    color = sky.outputs["Color"]

    def mixc(a, b, fac, blend="MIX"):
        m = n.new("ShaderNodeMix")
        m.data_type, m.blend_type = "RGBA", blend
        ins = [s for s in m.inputs if s.type == "RGBA"]
        fin = next(s for s in m.inputs if s.name == "Factor" and s.type == "VALUE")
        for sock, v in ((fin, fac), (ins[0], a), (ins[1], b)):
            if isinstance(v, (int, float)):
                sock.default_value = v
            elif isinstance(v, tuple):
                sock.default_value = v
            else:
                l.new(v, sock)
        return next(s for s in m.outputs if s.type == "RGBA")

    def math_node(op, a, b=None):
        m = n.new("ShaderNodeMath")
        m.operation = op
        for sock, v in zip(m.inputs, (a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                sock.default_value = v
            else:
                l.new(v, sock)
        return m.outputs[0]

    if clouds:
        # project the view direction onto a cloud deck: p = d.xy / max(d.z, eps)
        zc = math_node("MAXIMUM", sep.outputs["Z"], 0.035)
        px = math_node("DIVIDE", sep.outputs["X"], zc)
        py = math_node("DIVIDE", sep.outputs["Y"], zc)
        cxy = n.new("ShaderNodeCombineXYZ")
        l.new(px, cxy.inputs["X"])
        l.new(py, cxy.inputs["Y"])
        cxy.inputs["Z"].default_value = 0.37
        mp = n.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (0.45, 0.7, 1.0)
        l.new(cxy.outputs[0], mp.inputs["Vector"])
        noise = n.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 1.6
        noise.inputs["Detail"].default_value = 9.0
        noise.inputs["Roughness"].default_value = 0.58
        l.new(mp.outputs[0], noise.inputs["Vector"])
        dens = n.new("ShaderNodeMapRange")
        dens.inputs["From Min"].default_value, dens.inputs["From Max"].default_value = 0.42, 0.7
        l.new(noise.outputs["Fac"], dens.inputs["Value"])
        horizon = n.new("ShaderNodeMapRange")
        horizon.inputs["From Min"].default_value, horizon.inputs["From Max"].default_value = 0.02, 0.28
        l.new(sep.outputs["Z"], horizon.inputs["Value"])
        cover = math_node("MULTIPLY", dens.outputs["Result"], horizon.outputs["Result"])
        cover = math_node("MULTIPLY", cover, 0.85)
        # cloud brightness: sky luminance, lifted by forward scattering toward the sun, darker cores
        fs = math_node("MULTIPLY", powr(cosang.outputs[0], 6.0), 7.0)
        bright = math_node("ADD", fs, 3.2)
        core = math_node("SUBTRACT", 1.0, math_node("MULTIPLY", dens.outputs["Result"], 0.3))
        bright = math_node("MULTIPLY", bright, core)
        cl = math_node("MULTIPLY", lum.outputs[0], bright)
        cloud_rgb = n.new("ShaderNodeCombineRGB") if hasattr(bpy.types, "ShaderNodeCombineRGB") else None
        tint = n.new("ShaderNodeCombineColor")
        for k, f in (("Red", 1.0), ("Green", 0.93), ("Blue", 0.84)):
            l.new(math_node("MULTIPLY", cl, f), tint.inputs[k])
        if cloud_rgb:
            n.remove(cloud_rgb)
        color = mixc(color, tint.outputs[0], cover)

    # sun halo (the lamp lights the scene; this only shows the sun in the sky/background)
    halo_v = math_node("ADD", math_node("MULTIPLY", powr(cosang.outputs[0], 3000.0), 400.0),
                     math_node("MULTIPLY", powr(cosang.outputs[0], 40.0), 1.2))
    halo_c = n.new("ShaderNodeCombineColor")
    ref = math_node("MULTIPLY", lum.outputs[0], 1.0)
    for k, f in (("Red", 1.0), ("Green", 0.82), ("Blue", 0.58)):
        l.new(math_node("MULTIPLY", math_node("MULTIPLY", halo_v, ref), f), halo_c.inputs[k])
    if halo:
        color = mixc(color, halo_c.outputs[0], 1.0, "ADD")

    # below the horizon: a dim warm ground instead of the model's dark earth
    below = n.new("ShaderNodeMapRange")
    below.inputs["From Min"].default_value, below.inputs["From Max"].default_value = 0.0, -0.06
    l.new(sep.outputs["Z"], below.inputs["Value"])
    color = mixc(color, (ground * 1.0, ground * 0.92, ground * 0.8, 1.0), below.outputs["Result"])
    l.new(color, bg.inputs["Color"])
    return w
