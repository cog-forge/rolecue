"""Shared Blender tools. Each build runs in a fresh background process."""

import math
from math import cos, sin, tau
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

source = Path(__file__).parent / "source"
scene = bpy.context.scene


def xyz(p):
    return Vector((p[0], -p[2], p[1]))


def weave_normal():
    """Periodic two-ply warp/weft height field, tangent-space OpenGL normals."""
    size = 512
    y, x = np.indices((size, size)) * (tau / 16)
    warp = np.cos(x) * (0.6 + 0.35 * np.cos(y / 2))
    weft = np.cos(y) * (0.6 - 0.35 * np.cos(x / 2))
    height = warp + weft + 0.08 * np.sin(3 * x + 2 * y)
    dx = np.roll(height, 1, 1) - np.roll(height, -1, 1)
    dy = np.roll(height, 1, 0) - np.roll(height, -1, 0)
    normal = np.stack([dx, dy, np.ones_like(dx)], axis=-1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    pixels = np.ones((size, size, 4), dtype=np.float32)
    pixels[:, :, :3] = normal * 0.5 + 0.5
    image = bpy.data.images.new("Jacquard", width=size, height=size, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(pixels.ravel())
    image.pack()
    return image


weave = weave_normal()


def material(
    name,
    color,
    rough=0.52,
    metal=0,
    emit=0,
    wood=False,
    *,
    leather=False,
    fabric=0,
    sky=None,
):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    link = mat.node_tree.links.new
    shader = nodes.get("Principled BSDF").inputs
    rgba = [float(int(color[i : i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)] + [1]
    mat.diffuse_color = rgba
    shader["Base Color"].default_value = rgba
    shader["Metallic"].default_value = metal
    shader["Roughness"].default_value = rough
    if emit:
        shader["Emission Color"].default_value = rgba
        shader["Emission Strength"].default_value = emit

    def texture(file, x, y):
        tex = nodes.new("ShaderNodeTexImage")
        tex.location = (x, y)
        tex.image = bpy.data.images.load(str(source / file), check_existing=True)
        return tex.outputs[0]

    if wood:
        mix = nodes.new("ShaderNodeMixRGB")
        mix.blend_type = "MULTIPLY"
        mix.inputs[0].default_value = 1
        mix.inputs[2].default_value = rgba
        mix.location = (-500, 200)
        link(texture("diff.jpg", -900, 300), mix.inputs[1])
        link(mix.outputs[0], shader["Base Color"])
    if wood or leather:
        normal_file = "nor_gl.jpg" if wood else "leather.jpg"
        n = nodes.new("ShaderNodeNormalMap")
        n.location = (-500, -200)
        n.inputs["Strength"].default_value = 0.36 if wood else 0.62
        link(texture(normal_file, -900, -200), n.inputs["Color"])
        bpy.data.images[normal_file].colorspace_settings.name = "Non-Color"
        link(n.outputs[0], shader["Normal"])
    if fabric:
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = weave
        tex.location = (-900, -200)
        n = nodes.new("ShaderNodeNormalMap")
        n.location = (-500, -200)
        n.inputs["Strength"].default_value = fabric
        link(tex.outputs[0], n.inputs["Color"])
        link(n.outputs[0], shader["Normal"])
    if sky:
        link(texture(sky, -700, 0), shader["Emission Color"])
    return mat


groups = {}
parent = None


def empty(name, p, owner=None):
    ob = bpy.data.objects.new(name, None)
    scene.collection.objects.link(ob)
    ob.parent = owner
    ob.location = xyz(p)
    ob.empty_display_size = 0.08
    return ob


# The seated markers stay fixed while Chair slides. Lever and Handle are local.
ANCHOR_DEFAULTS = {
    "Spawn": (0, 0, 0),
    "Seat": (-0.342, 0.473, 4.483),
    "ArmLeft": (-0.162, 0.701, 4.198),
    "ArmRight": (-0.162, 0.701, 4.768),
    "Candidate": (1.71, 1.294, 4.483),
    "Focus": (-0.33, 0.941, 4.483),
    "Door": (-0.49, 0, 0.81),
    "Lever": (0.82, 0.945, 0),
    "Handle": (-0.065, 0.025, -0.065),
    "Chair": (0, 0, 0),
    "DeskFocus": (0.914, 0.79, 4.483),
    "Window": (0.2, 1.8, 5.94),
}


def anchor(name, owner=None):
    return empty(name, ANCHOR_DEFAULTS[name], owner)


def mesh(mat, verts, faces, bevel=0, smooth=False):
    v, f = groups.setdefault((parent, mat, bevel, smooth), ([], []))
    start = len(v)
    v.extend(xyz(p) for p in verts)
    f.extend(tuple(start + i for i in face) for face in faces)


def box(mat, x, y, z, w, h, d, b=0, angle=0, tilt=0):
    verts = []
    for i in range(8):
        a, c, e = [
            (1 if i & bit else -1) * size / 2 for bit, size in zip((1, 2, 4), (w, h, d))
        ]
        a, c = a * cos(tilt) - c * sin(tilt), a * sin(tilt) + c * cos(tilt)
        verts.append(
            (
                x + a * cos(angle) - e * sin(angle),
                y + c,
                z + a * sin(angle) + e * cos(angle),
            )
        )
    mesh(
        mat,
        verts,
        [
            (0, 2, 3, 1),
            (4, 5, 7, 6),
            (0, 1, 5, 4),
            (2, 6, 7, 3),
            (0, 4, 6, 2),
            (1, 3, 7, 5),
        ],
        b,
    )


def tube(mat, a, b, r, r2=None, n=16):
    a, b = Vector(a), Vector(b)
    axis = (b - a).normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    verts = [
        p + radius * (u * cos(i * tau / n) + v * sin(i * tau / n))
        for p, radius in [(a, r), (b, r if r2 is None else r2)]
        for i in range(n)
    ]
    faces = [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    faces += [tuple(reversed(range(n))), tuple(range(n, n * 2))]
    mesh(mat, verts, faces, 0, True)


def column(mat, x, y, z, r, h, r2=None, n=32):
    tube(mat, (x, y, z), (x, y + h, z), r, r2, n)


def finish_geometry(uv_scales, backdrop=None, world_pivots=()):
    # Batch geometry by material and movable owner. Bake small edge radii and
    # project UVs in world units so boards share a consistent grain scale.
    for (owner, mat, bevel, smooth), (verts, faces) in groups.items():
        data = bpy.data.meshes.new(mat.name)
        data.from_pydata(verts, [], faces)
        if bevel:
            bm = bmesh.new()
            bm.from_mesh(data)
            bmesh.ops.bevel(
                bm,
                geom=list(bm.edges),
                offset=bevel,
                segments=4 if bevel > 0.01 else 2,
                affect="EDGES",
            )
            bm.to_mesh(data)
            bm.free()
        data.update()
        if mat in uv_scales:
            uv = data.uv_layers.new()
            for poly in data.polygons:
                for idx in poly.loop_indices:
                    a, b, c = data.vertices[data.loops[idx].vertex_index].co
                    if mat == backdrop:
                        coord = (
                            0.5 - (a + 6 - b - 11.5) * 0.7071 / 32,
                            0.5 + (c - 0.84) / 12.8,
                        )
                    elif abs(poly.normal.z) > 0.6:
                        coord = (a * 0.62, b * 0.62)
                    else:
                        coord = ((a + b) * 0.46, c * 0.46)
                    scale = uv_scales[mat]
                    uv.data[idx].uv = tuple(value * scale for value in coord)
        if smooth:
            for poly in data.polygons:
                poly.use_smooth = len(poly.vertices) == 4
        ob = bpy.data.objects.new(mat.name, data)
        scene.collection.objects.link(ob)
        ob.parent = owner
        if owner in world_pivots:
            ob.location = -owner.location
        data.materials.append(mat)
        if bevel:
            for poly in data.polygons:
                poly.use_smooth = True
            ob.modifiers.new("Face normals", "WEIGHTED_NORMAL")


def bake_contacts(exclude, uv_scales):
    # Precompute soft ambient contact on the high-visibility horizontal planes.
    # A second UV set is not needed. Rasterize occlusion into vertex colour.
    verts, faces = [], []
    for obj in scene.objects:
        if obj.type != "MESH" or obj.parent or obj.data.materials[0] in exclude:
            continue
        start = len(verts)
        verts.extend(v.co.copy() for v in obj.data.vertices)
        faces.extend(
            tuple(start + i for i in face.vertices) for face in obj.data.polygons
        )
    tree = BVHTree.FromPolygons(verts, faces)
    directions = []
    for i in range(32):
        u = (i + 0.5) / 32
        directions.append(
            Vector(
                (
                    math.sqrt(u) * cos(i * 2.4),
                    math.sqrt(u) * sin(i * 2.4),
                    math.sqrt(1 - u),
                )
            )
        )

    def contact_surface(mat, x, y, z, width, depth, nx, nz, radius):
        verts = []
        faces = []
        values = []
        for row in range(nz + 1):
            for col in range(nx + 1):
                p = xyz((x + width * (col / nx - 0.5), y, z - depth * (row / nz - 0.5)))
                verts.append(p)
                hits = [tree.ray_cast(p, d, radius)[3] for d in directions]
                shade = max(
                    0.13,
                    1
                    - 1.55
                    * sum(1 - dist / radius for dist in hits if dist is not None)
                    / len(hits),
                )
                values.append((shade, shade, shade, 1))
                i = len(verts) - 1
                if col and row:
                    faces.append((i - nx - 2, i - nx - 1, i, i - 1))
        data = bpy.data.meshes.new("Contact")
        data.from_pydata(verts, [], faces)
        colors = data.color_attributes.new("Contact", "BYTE_COLOR", "POINT")
        for i, color in enumerate(values):
            colors.data[i].color = color
        uv = data.uv_layers.new()
        for idx, loop in enumerate(data.loops):
            a, b, _ = verts[loop.vertex_index]
            factor = 0.62 * uv_scales.get(mat, 1)
            uv.data[idx].uv = (a * factor, b * factor)
        data.materials.append(mat)
        ob = bpy.data.objects.new("Contact " + mat.name, data)
        scene.collection.objects.link(ob)

    return contact_surface


def export(output):
    # Bevel widths require separate construction batches, not separate draws.
    # Freeze weighted normals before joining. Keep contact layers (COLOR_0)
    # separate, and never weld across a hinge, moving chair or plant pivot.
    batches = {}
    for obj in list(scene.objects):
        if obj.type != "MESH":
            continue
        if obj.modifiers:
            with bpy.context.temp_override(object=obj, active_object=obj):
                bpy.ops.object.modifier_apply(modifier="Face normals")
        key = (obj.parent, obj.data.materials[0], bool(obj.data.color_attributes))
        batches.setdefault(key, []).append(obj)

    for objects in batches.values():
        if len(objects) < 2:
            continue
        active = next(
            (obj for obj in objects if obj.data.has_custom_normals), objects[0]
        )
        with bpy.context.temp_override(
            active_object=active, selected_editable_objects=objects
        ):
            bpy.ops.object.join()

    bpy.ops.file.pack_all()
    bpy.ops.export_scene.gltf(
        filepath=str(output / "room.glb"),
        export_apply=True,
        export_vertex_color="ACTIVE",
        export_animations=False,
        export_image_format="JPEG",
        export_jpeg_quality=89,
    )


# Preview lighting is local to Blender. Browser lighting is defined separately.
def lamp(name, p, target, energy, size, color):
    data = bpy.data.lights.new(name, "AREA")
    ob = bpy.data.objects.new(name, data)
    scene.collection.objects.link(ob)
    ob.location = xyz(p)
    ob.rotation_euler = (xyz(target) - ob.location).to_track_quat("-Z", "Y").to_euler()
    data.energy = energy
    data.size = size
    data.color = color


def save_preview(path):
    cam = bpy.data.cameras.new("Candidate camera")
    scene.camera = bpy.data.objects.new("Candidate camera", cam)
    scene.collection.objects.link(scene.camera)
    scene.camera.location = bpy.data.objects["Candidate"].location
    scene.camera.rotation_euler = (
        (bpy.data.objects["Focus"].location - scene.camera.location)
        .to_track_quat("-Z", "Y")
        .to_euler()
    )
    cam.lens = 31
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.render.resolution_x = 1440
    scene.render.resolution_y = 810
    bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True)
