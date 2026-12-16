"""Red poster backdrop for the 2D landing page: a dark studio floor, red back light and patchy smoke.

blender --background --factory-startup --python-exit-code 1 --python poster_backdrop.py -- WIDTH SAMPLES OUT.png
"""
import sys

import bpy
from mathutils import Vector

width, samples, out = sys.argv[sys.argv.index("--") + 1:][:3]
width, samples = int(width), int(samples)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def node_material(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    return mat, nt, nt.nodes.new("ShaderNodeOutputMaterial")


def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def add_light(name, kind, location, color, energy, target=None, **props):
    data = bpy.data.lights.new(name, kind)
    data.color, data.energy = color, energy
    for key, value in props.items():
        setattr(data, key, value)
    obj = bpy.data.objects.new(name, data)
    obj.location = location
    scene.collection.objects.link(obj)
    if target:
        aim(obj, target)
    obj.visible_camera = False  # light the set without appearing in it
    return obj


# floor: near black, slightly glossy so the back light smears towards the camera
bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 10, 0))
floor_mat, nt, output = node_material("floor")
bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
bsdf.inputs["Base Color"].default_value = (0.05, 0.012, 0.01, 1)
bsdf.inputs["Roughness"].default_value = 0.36
noise = nt.nodes.new("ShaderNodeTexNoise")
noise.inputs["Scale"].default_value = 90
noise.inputs["Detail"].default_value = 8
coords = nt.nodes.new("ShaderNodeTexCoord")
nt.links.new(coords.outputs["Object"], noise.inputs["Vector"])
bump = nt.nodes.new("ShaderNodeBump")
bump.inputs["Strength"].default_value = 0.22
nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
nt.links.new(bsdf.outputs["BSDF"], output.inputs["Surface"])
bpy.context.object.data.materials.append(floor_mat)

# smoke: one box of noise-shaped volume behind where the subject stands
bpy.ops.mesh.primitive_cube_add(size=2, location=(0, 9.5, 3.0))
box = bpy.context.object
box.scale = (13, 3.0, 3.2)
smoke_mat, nt, output = node_material("smoke")
coords = nt.nodes.new("ShaderNodeNewGeometry")
noise = nt.nodes.new("ShaderNodeTexNoise")
noise.inputs["Scale"].default_value = 0.42
noise.inputs["Detail"].default_value = 7
noise.inputs["Roughness"].default_value = 0.66
noise.inputs["Distortion"].default_value = 0.8
nt.links.new(coords.outputs["Position"], noise.inputs["Vector"])
ramp = nt.nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].position = 0.46
ramp.color_ramp.elements[1].position = 0.70
nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
density = nt.nodes.new("ShaderNodeMath")
density.operation = "MULTIPLY"
density.inputs[1].default_value = 0.16
nt.links.new(ramp.outputs["Color"], density.inputs[0])
volume = nt.nodes.new("ShaderNodeVolumePrincipled")
volume.inputs["Color"].default_value = (0.85, 0.55, 0.52, 1)
volume.inputs["Anisotropy"].default_value = 0.45
nt.links.new(density.outputs["Value"], volume.inputs["Density"])
nt.links.new(volume.outputs["Volume"], output.inputs["Volume"])
box.data.materials.append(smoke_mat)

# light: a hot red source low behind the subject (right of centre), a wide red wash, a faint left fill
add_light("hot", "POINT", (3.3, 9.0, 1.9), (1.0, 0.10, 0.025), 520, shadow_soft_size=0.5)
add_light("wash", "AREA", (2.2, 10.5, 4.6), (1.0, 0.018, 0.008), 420, target=(2.0, 3.0, 1.2), size=6.0)
kick = add_light("floor_kick", "AREA", (2.6, 7.5, 0.7), (1.0, 0.03, 0.012), 110, target=(2.4, 0.0, 0.0), size=2.2)
kick.visible_glossy = False
add_light("left", "AREA", (-8.0, 7.0, 2.6), (0.75, 0.02, 0.03), 60, target=(-3.0, 6.0, 1.0), size=4.0)

camera_data = bpy.data.cameras.new("camera")
camera_data.lens = 38
camera_data.shift_y = 0.17  # keeps the horizon low without tilting
camera = bpy.data.objects.new("camera", camera_data)
camera.location = (0, -6.5, 1.35)
camera.rotation_euler = (1.5707963, 0, 0)
scene.collection.objects.link(camera)
scene.camera = camera

world = bpy.data.worlds.new("black")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.0018, 0.0012, 0.0016, 1)
scene.world = world

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = samples
scene.cycles.use_denoising = True
scene.cycles.volume_bounces = 1
scene.render.resolution_x = width
scene.render.resolution_y = width * 10 // 16
scene.view_settings.view_transform = "Standard"
scene.render.image_settings.file_format = "PNG"
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
print("BACKDROP", out)
