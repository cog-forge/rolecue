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
        # The exporter turns exactly this node into a texture and a factor. Others lose the tint.
        mix = nodes.new("ShaderNodeMix")
        mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
        mix.inputs["Factor"].default_value = 1
        colours = [socket for socket in mix.inputs if socket.type == "RGBA"]
        link(texture("white_oak_diff.jpg", -900, 300), colours[0])
        colours[1].default_value = rgba
        link(
            next(socket for socket in mix.outputs if socket.type == "RGBA"),
            shader["Base Color"],
        )
    if wood or leather:
        normal_file = "white_oak_nor_gl.jpg" if wood else "leather.jpg"
        n = nodes.new("ShaderNodeNormalMap")
        n.location = (-500, -200)
        n.inputs["Strength"].default_value = 0.3 if wood else 0.62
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
# How much of the light map the next shapes get, compared with their size. Give much to what the
# Candidate looks at from the chair, little to what is only passed by.
weight = 1.0
WEIGHT = "light_weight"
APART = "apart"


def empty(name, p, owner=None):
    ob = bpy.data.objects.new(name, None)
    scene.collection.objects.link(ob)
    ob.parent = owner
    ob.location = xyz(p)
    ob.empty_display_size = 0.08
    return ob


# Close enough to the desk that both hands rest on it.
SEAT = -0.1
# Lever and Handle are local.
ANCHOR_DEFAULTS = {
    "Spawn": (0, 0, 0),
    "Seat": (SEAT, 0.473, 4.483),
    "ArmLeft": (SEAT + 0.18, 0.701, 4.198),
    "ArmRight": (SEAT + 0.18, 0.701, 4.768),
    "Candidate": (1.79, 1.294, 4.483),
    "Focus": (SEAT + 0.012, 0.965, 4.483),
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
    v, f = groups.setdefault((parent, mat, bevel, smooth, weight), ([], []))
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


def pipe(mat, points, r, n=12, closed=False):
    """A bent tube in one piece, so that light runs along it without seams."""
    points = [Vector(p) for p in points]
    count = len(points)
    verts, faces = [], []
    u = None
    for i, p in enumerate(points):
        before = points[(i - 1) % count] if closed or i else p
        after = points[(i + 1) % count] if closed or i + 1 < count else p
        axis = (after - before).normalized()
        # Carry the frame along, so that the skin does not twist.
        u = axis.orthogonal() if u is None else u - axis * u.dot(axis)
        u.normalize()
        v = axis.cross(u)
        for j in range(n):
            a = j * tau / n
            verts.append(p + r * (u * cos(a) + v * sin(a)))
            if i:
                k = (i - 1) * n
                faces.append((k + j, k + (j + 1) % n, k + n + (j + 1) % n, k + n + j))
    if closed:
        k = (count - 1) * n
        faces += [(k + j, k + (j + 1) % n, (j + 1) % n, j) for j in range(n)]
    else:
        end = (count - 1) * n
        faces += [tuple(reversed(range(n))), tuple(range(end, end + n))]
    mesh(mat, verts, faces, 0, True)


def column(mat, x, y, z, r, h, r2=None, n=32):
    tube(mat, (x, y, z), (x, y + h, z), r, r2, n)


def picture(mat, corner, across, up):
    """A flat picture that shows its whole image once. The corner is its lower left one."""
    a, w, h = xyz(corner), xyz(across), xyz(up)
    data = bpy.data.meshes.new(mat.name)
    data.from_pydata([a, a + w, a + w + h, a + h], [], [(0, 1, 2, 3)])
    uv = data.uv_layers.new()
    for loop, point in zip(uv.data, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop.uv = point
    data.materials.append(mat)
    ob = bpy.data.objects.new(mat.name, data)
    ob[WEIGHT] = weight
    scene.collection.objects.link(ob)
    return ob


def panorama(mat, centre, radius, first, last, horizon, columns=48):
    """What is outside, bent around the room so that no window shows its end.

    The angles are degrees from +X towards +Z, seen from the middle of the room, and `horizon` is
    the height in the image that lies at the eyes, from 0 at its bottom.
    """
    image = next(n.image for n in mat.node_tree.nodes if n.type == "TEX_IMAGE")
    a, b = math.radians(first), math.radians(last)
    height = radius * abs(b - a) * image.size[1] / image.size[0]
    low = 1.35 - height * horizon
    verts, faces = [], []
    for i in range(columns + 1):
        t = a + (b - a) * i / columns
        x, z = centre[0] + radius * cos(t), centre[1] + radius * sin(t)
        verts += [xyz((x, low, z)), xyz((x, low + height, z))]
        if i:
            faces.append((2 * i - 2, 2 * i, 2 * i + 1, 2 * i - 1))
    data = bpy.data.meshes.new(mat.name)
    data.from_pydata(verts, [], faces)
    uv = data.uv_layers.new()
    for idx, loop in enumerate(data.loops):
        i = loop.vertex_index
        uv.data[idx].uv = (i // 2 / columns, i % 2)
    data.materials.append(mat)
    ob = bpy.data.objects.new(mat.name, data)
    ob[APART] = True
    # The sun is behind it, and the lamp of the window stands for its light.
    ob.visible_shadow = ob.visible_diffuse = False
    scene.collection.objects.link(ob)


def finish_geometry(uv_scales, world_pivots=()):
    # Batch geometry by material and movable owner. Bake small edge radii and
    # project UVs in world units so boards share a consistent grain scale.
    for (owner, mat, bevel, smooth, share), (verts, faces) in groups.items():
        data = bpy.data.meshes.new(mat.name)
        data.from_pydata(verts, [], faces)
        if smooth and not bevel:
            # A curved surface is written face by face. Joined, it gets one piece of the light map
            # instead of a patchwork with a seam around each face.
            bm = bmesh.new()
            bm.from_mesh(data)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
            bm.to_mesh(data)
            bm.free()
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
                    if abs(poly.normal.z) > 0.6:
                        coord = (a * 0.62, b * 0.62)
                    else:
                        coord = ((a + b) * 0.46, c * 0.46)
                    scale = uv_scales[mat]
                    uv.data[idx].uv = tuple(value * scale for value in coord)
        if smooth:
            for poly in data.polygons:
                poly.use_smooth = len(poly.vertices) == 4
        ob = bpy.data.objects.new(mat.name, data)
        ob[WEIGHT] = share
        scene.collection.objects.link(ob)
        ob.parent = owner
        if owner in world_pivots:
            ob.location = -owner.location
        data.materials.append(mat)
        if bevel:
            for poly in data.polygons:
                poly.use_smooth = True
            ob.modifiers.new("Face normals", "WEIGHTED_NORMAL")


def somebody():
    """The interviewer, for the light only: the chair and the desk are darker where a body is."""
    x, z = SEAT, ANCHOR_DEFAULTS["Seat"][2]
    for (dx, y, dz), size in (
        ((0.04, 1.27, 0), (0.22, 0.26, 0.18)),
        ((-0.02, 0.84, 0), (0.24, 0.7, 0.38)),
        ((0.09, 0.9, -0.25), (0.24, 0.34, 0.11)),
        ((0.09, 0.9, 0.25), (0.24, 0.34, 0.11)),
        ((0.42, 0.81, -0.13), (0.12, 0.07, 0.26)),
        ((0.42, 0.81, 0.13), (0.12, 0.07, 0.26)),
        ((0.26, 0.54, -0.1), (0.55, 0.15, 0.17)),
        ((0.26, 0.54, 0.1), (0.55, 0.15, 0.17)),
    ):
        shape = bmesh.new()
        bmesh.ops.create_uvsphere(shape, u_segments=16, v_segments=10, radius=0.5)
        bmesh.ops.scale(shape, vec=(size[0], size[2], size[1]), verts=shape.verts)
        data = bpy.data.meshes.new("Stand-in")
        shape.to_mesh(data)
        shape.free()
        ob = bpy.data.objects.new("Stand-in", data)
        scene.collection.objects.link(ob)
        ob.location = xyz((x + dx, y, z + dz))


def cushion(mat, centre, size, *, curve=0.0, tilt=0.0, around=(0, 0)):
    """Upholstery: a full, soft box. `curve` bends its sides forwards, `tilt` leans it back around a
    point of the XY plane."""
    shape = bmesh.new()
    bmesh.ops.create_cube(shape, size=1)
    bmesh.ops.subdivide_edges(shape, edges=list(shape.edges), cuts=9, use_grid_fill=True)
    w, h, d = size
    verts = []
    for vertex in shape.verts:
        p = vertex.co * 2
        # A superellipse: flat in the middle, round at the edge.
        length = (abs(p.x) ** 5 + abs(p.y) ** 5 + abs(p.z) ** 5) ** 0.2
        p *= max(map(abs, p)) / length
        puff = 1 + 0.12 * (1 - p.y**2) * (1 - p.z**2)
        x = centre[0] + p.x * w / 2 * puff + curve * p.y**2
        y = centre[1] + p.z * h / 2
        dx, dy = x - around[0], y - around[1]
        x = around[0] + dx * cos(tilt) - dy * sin(tilt)
        y = around[1] + dx * sin(tilt) + dy * cos(tilt)
        verts.append((x, y, centre[2] - p.y * d / 2))
    shape.faces.ensure_lookup_table()
    mesh(mat, verts, [tuple(v.index for v in f.verts) for f in shape.faces], smooth=True)
    shape.free()


# Light. All of it goes into the light map and the reflections. None of it is sent to the browser.


def lamp(name, p, target, size, watts, tint):
    data = bpy.data.lights.new(name, "AREA")
    data.shape, data.size, data.size_y = "RECTANGLE", *size
    data.energy = watts
    data.color = [(int(tint[i : i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)]
    ob = bpy.data.objects.new(name, data)
    scene.collection.objects.link(ob)
    ob.location = xyz(p)
    ob.rotation_euler = (xyz(target) - ob.location).to_track_quat("-Z", "Y").to_euler()
    ob.visible_camera = False


def sun(direction, strength, tint, softness=1.2):
    data = bpy.data.lights.new("Sun", "SUN")
    data.energy, data.angle = strength, math.radians(softness)
    data.color = [(int(tint[i : i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)]
    ob = bpy.data.objects.new("Sun", data)
    scene.collection.objects.link(ob)
    ob.rotation_euler = xyz(direction).to_track_quat("-Z", "Y").to_euler()


def sky(tint, strength):
    world = bpy.data.worlds.new("Sky")
    scene.world = world
    world.use_nodes = True
    node = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    node.inputs[0].default_value = [(int(tint[i : i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)] + [1]
    node.inputs[1].default_value = strength
