"""Shared modelling kit for the portfolio's scene-native GLBs (hangar, airbase).

Everything is authored in three.js coordinates through V(); geometry goes into a few bmesh Groups with per-face
materials; realize() turns groups into objects; finish() adds world-scale box UVs, bakes AO (+ grime) into vertex
colours and exports a Draco + WebP GLB whose root carries extras {cp_native: 1}.
"""

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

scene = None
T = None
TILE = {}
UVSWAP = set()       # materials whose up-facing faces swap u/v (directional patterns)


def setup(tex_dir):
    global scene, T
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    T = Path(tex_dir)
    TILE.clear()
    UVSWAP.clear()
    return scene


def V(x, y, z):
    return Vector((x, -z, y))


def Bv(v):
    return Vector((v[0], -v[2], v[1]))


def lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def tex_mat(name, set_name, tile, tint=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    bsdf = nodes.get("Principled BSDF")

    def img(fname, color):
        nd = nodes.new("ShaderNodeTexImage")
        nd.image = bpy.data.images.load(str(T / fname), check_existing=True)
        nd.image.colorspace_settings.name = "sRGB" if color else "Non-Color"
        return nd

    a = img(f"{set_name}_albedo.png", True)
    links.new(a.outputs["Color"], bsdf.inputs["Base Color"])
    o = img(f"{set_name}_orm.png", False)
    sep = nodes.new("ShaderNodeSeparateColor")
    links.new(o.outputs["Color"], sep.inputs["Color"])
    links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    nimg = img(f"{set_name}_normal.png", False)
    nm = nodes.new("ShaderNodeNormalMap")
    links.new(nimg.outputs["Color"], nm.inputs["Color"])
    links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    TILE[name] = tile
    return name


def flat_mat(name, rgb, rough=0.6, metal=0.0, emit=None, strength=1.0, alpha=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*[lin(c) for c in rgb], 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*[lin(c) for c in emit], 1)
        b.inputs["Emission Strength"].default_value = strength
    if alpha is not None:
        b.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
    TILE[name] = 1.0
    return name


class Group:
    def __init__(self, name):
        self.name, self.bm, self.mats = name, bmesh.new(), []

    def tag(self, verts, mat, smooth=False):
        if mat not in self.mats:
            self.mats.append(mat)
        i = self.mats.index(mat)
        for f in {f for v in verts for f in v.link_faces}:
            f.material_index = i
            f.smooth = smooth


def frame(r, u, n):
    M = Matrix.Identity(4)
    for i, v in enumerate((Bv(r), Bv(u), Bv(n))):
        for k in range(3):
            M[k][i] = v[k]
    return M


def yaw(deg):
    """Rotation about three.js +y (Blender +z)."""
    return Matrix.Rotation(math.radians(deg), 4, "Z")


def box(g, mat, c, s, rot=None, origin=None):
    o = origin or Vector((0, 0, 0))
    M = Matrix.Translation(V(*c) - o) @ (rot or Matrix.Identity(4)) @ Matrix.Diagonal((s[0], s[2], s[1], 1))
    g.tag(bmesh.ops.create_cube(g.bm, size=1.0, matrix=M)["verts"], mat)


def beam(g, mat, p0, p1, w, h, origin=None):
    o = origin or Vector((0, 0, 0))
    a, b = V(*p0) - o, V(*p1) - o
    d = b - a
    q = Vector((1, 0, 0)).rotation_difference(d.normalized())
    M = Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((d.length, w, h, 1))
    g.tag(bmesh.ops.create_cube(g.bm, size=1.0, matrix=M)["verts"], mat)


def cyl(g, mat, p0, p1, r, r2=None, seg=12, origin=None, caps=True):
    o = origin or Vector((0, 0, 0))
    a, b = V(*p0) - o, V(*p1) - o
    d = b - a
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    M = Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4()
    vs = bmesh.ops.create_cone(g.bm, cap_ends=caps, cap_tris=False, segments=seg, radius1=r,
                               radius2=r if r2 is None else r2, depth=d.length, matrix=M)["verts"]
    g.tag(vs, mat, smooth=True)
    for f in {f for v in vs for f in v.link_faces}:
        if len(f.verts) > 4:
            f.smooth = False


def sphere(g, mat, c, r, seg=16, rings=10, hemi=False, origin=None):
    o = origin or Vector((0, 0, 0))
    vs = bmesh.ops.create_uvsphere(g.bm, u_segments=seg, v_segments=rings, radius=r,
                                   matrix=Matrix.Translation(V(*c) - o))["verts"]
    if hemi:
        cz = (V(*c) - o).z
        kill = [v for v in vs if v.co.z < cz - 1e-4]
        bmesh.ops.delete(g.bm, geom=kill, context="VERTS")
        vs = [v for v in vs if v.is_valid]
    g.tag(vs, mat, smooth=True)


def ibeam(g, mat, x, z, y0, y1, depth=0.6, flange=0.42, tf=0.05, tw=0.035, along_x=True, origin=None):
    yc, L = (y0 + y1) / 2, y1 - y0
    if along_x:
        box(g, mat, (x, yc, z), (depth - 2 * tf, L, tw), origin=origin)
        box(g, mat, (x + (depth - tf) / 2, yc, z), (tf, L, flange), origin=origin)
        box(g, mat, (x - (depth - tf) / 2, yc, z), (tf, L, flange), origin=origin)
    else:
        box(g, mat, (x, yc, z), (tw, L, depth - 2 * tf), origin=origin)
        box(g, mat, (x, yc, z + (depth - tf) / 2), (flange, L, tf), origin=origin)
        box(g, mat, (x, yc, z - (depth - tf) / 2), (flange, L, tf), origin=origin)


def prism_z(g, mat, pts_xy, z0, z1, origin=None):
    """Polygon in a three.js x-y plane extruded from z0 to z1."""
    o = origin or Vector((0, 0, 0))
    front = [g.bm.verts.new(V(x, y, z1) - o) for x, y in pts_xy]
    back = [g.bm.verts.new(V(x, y, z0) - o) for x, y in pts_xy]
    g.bm.faces.new(front)
    g.bm.faces.new(list(reversed(back)))
    for i in range(len(front)):
        j = (i + 1) % len(front)
        g.bm.faces.new([front[i], back[i], back[j], front[j]])
    g.tag(front + back, mat)


def prism_x(g, mat, pts_yz, x0, x1, origin=None):
    """Polygon in a three.js y-z plane (side profile) extruded from x0 to x1."""
    o = origin or Vector((0, 0, 0))
    a = [g.bm.verts.new(V(x0, y, z) - o) for y, z in pts_yz]
    b = [g.bm.verts.new(V(x1, y, z) - o) for y, z in pts_yz]
    g.bm.faces.new(a)
    g.bm.faces.new(list(reversed(b)))
    for i in range(len(a)):
        j = (i + 1) % len(a)
        g.bm.faces.new([a[i], a[j], b[j], b[i]])
    g.tag(a + b, mat)


def arch(g, mat, cx, cz, span, rise, length, thick, seg=14, along="z", origin=None):
    """Hardened-shelter vault: a half-ellipse cross-section (span x rise) extruded `length`, centred at (cx, cz)."""
    o = origin or Vector((0, 0, 0))
    outer, inner = [], []
    for i in range(seg + 1):
        a = math.pi * i / seg
        outer.append(((span / 2 + thick) * math.cos(a), (rise + thick) * math.sin(a)))
        inner.append(((span / 2) * math.cos(a), rise * math.sin(a)))
    ring = outer + list(reversed(inner))
    if along == "z":
        f = [g.bm.verts.new(V(cx + u, y, cz + length / 2) - o) for u, y in ring]
        b = [g.bm.verts.new(V(cx + u, y, cz - length / 2) - o) for u, y in ring]
    else:
        f = [g.bm.verts.new(V(cx + length / 2, y, cz + u) - o) for u, y in ring]
        b = [g.bm.verts.new(V(cx - length / 2, y, cz + u) - o) for u, y in ring]
    n = len(ring)
    for i in range(n):
        j = (i + 1) % n
        g.bm.faces.new([f[i], f[j], b[j], b[i]])
    g.tag(f + b, mat)


R_FRONT = Matrix.Rotation(math.radians(90), 4, "X")                      # text faces three +z
R_LEFT = Matrix.Rotation(math.radians(90), 4, "Z") @ R_FRONT               # faces +x
R_RIGHT = Matrix.Rotation(math.radians(-90), 4, "Z") @ R_FRONT             # faces -x
R_BACK = Matrix.Rotation(math.radians(180), 4, "Z") @ R_FRONT              # faces -z
R_UP = Matrix.Identity(4)                                                   # lies flat, reads toward -z


def text(g, mat, body, size, pos, rot, depth=0.02, origin=None):
    cu = bpy.data.curves.new("txt", type="FONT")
    cu.body, cu.size, cu.extrude = body, size, depth
    cu.align_x, cu.align_y, cu.resolution_u = "CENTER", "CENTER", 3
    ob = bpy.data.objects.new("txt", cu)
    scene.collection.objects.link(ob)
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    o = origin or Vector((0, 0, 0))
    M = Matrix.Translation(V(*pos) - o) @ rot
    vs = [g.bm.verts.new(M @ v.co) for v in me.vertices]
    for p in me.polygons:
        try:
            g.bm.faces.new([vs[i] for i in p.vertices])
        except ValueError:
            pass
    g.tag(vs, mat)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)


def realize(g, root, location=None, dense=(), cut=1.5, bounds=(-200, 200)):
    bmesh.ops.recalc_face_normals(g.bm, faces=g.bm.faces)
    if dense:
        lo = (location or Vector())
        for axis in range(3):
            k = 0
            while True:
                c = bounds[0] + k * cut
                if c > bounds[1]:
                    break
                k += 1
                faces = [f for f in g.bm.faces if g.mats[f.material_index] in dense]
                if not faces:
                    break
                co = Vector((0, 0, 0))
                co[axis] = c - lo[axis]
                geom = list({e for f in faces for e in f.edges}) + faces
                bmesh.ops.bisect_plane(g.bm, geom=geom, plane_co=co,
                                       plane_no=Vector([1.0 if i == axis else 0.0 for i in range(3)]))
    me = bpy.data.meshes.new(g.name)
    g.bm.to_mesh(me)
    g.bm.free()
    for m in g.mats:
        me.materials.append(bpy.data.materials[m])
    ob = bpy.data.objects.new(g.name, me)
    scene.collection.objects.link(ob)
    ob.parent = root
    if location is not None:
        ob.location = location
    return ob


def box_uvs(objs):
    bpy.context.view_layer.update()
    for ob in objs:
        me = ob.data
        uv = me.uv_layers.new(name="UVMap")
        mw = ob.matrix_world
        for poly in me.polygons:
            mat = ob.material_slots[poly.material_index].material.name
            tile = TILE.get(mat, 1.0)
            n = poly.normal
            ax = max(range(3), key=lambda i: abs(n[i]))
            for li in poly.loop_indices:
                p = mw @ me.vertices[me.loops[li].vertex_index].co
                if ax == 0:
                    u, v = p.y, p.z
                elif ax == 1:
                    u, v = p.x, p.z
                else:
                    u, v = (p.y, p.x) if mat in UVSWAP else (p.x, p.y)
                uv.data[li].uv = (u / tile, v / tile)


def bake_vertex_ao(objs, distance=3.0, samples=32, skip=(), splash=2.5, floor_size=900):
    for ob in objs:
        col = ob.data.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
        ob.data.color_attributes.active_color = col
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    world = bpy.data.worlds.new("bake")
    scene.world = world
    world.light_settings.distance = distance
    bpy.ops.mesh.primitive_plane_add(size=floor_size, location=(0, 0, 0))
    floor = bpy.context.active_object
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    scene.render.bake.target = "VERTEX_COLORS"
    bpy.ops.object.bake(type="AO")
    bpy.data.objects.remove(floor)
    for ob in objs:
        me = ob.data
        col = me.color_attributes["Col"]
        mw = ob.matrix_world
        for poly in me.polygons:
            mat = ob.material_slots[poly.material_index].material.name
            for li in poly.loop_indices:
                p = mw @ me.vertices[me.loops[li].vertex_index].co
                ao = col.data[li].color[0]
                if mat in skip:
                    ao = max(ao, 0.85)
                s = 1 - 0.2 * (1 - min(1.0, max(p.z, 0.0) / splash))
                nse = 0.5 + 0.5 * math.sin(p.x * 0.37 + p.y * 0.21) * math.sin(p.y * 0.29 - p.z * 0.31) * math.sin(p.z * 0.43 + p.x * 0.17)
                c = (ao ** 0.85) * s * (0.88 + 0.12 * nse)
                col.data[li].color = (c, c, c, 1.0)


def export(path, root, objs, quality=82):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    root.select_set(True)
    for ob in objs:
        ob.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
        export_image_format="WEBP", export_image_quality=quality, export_extras=True, export_vertex_color="ACTIVE",
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
        export_draco_position_quantization=16, export_draco_texcoord_quantization=16)
    tris = sum(sum(len(p.vertices) - 2 for p in ob.data.polygons) for ob in objs if ob.type == "MESH")
    return tris, path.stat().st_size // 1024


def make_root(name, model):
    root = bpy.data.objects.new(name, None)
    scene.collection.objects.link(root)
    root["cp_native"] = 1
    root["cp_model"] = model
    return root
