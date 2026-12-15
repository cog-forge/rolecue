"""blender -b --factory-startup -P scripts/rooms/executive.py
Author in metres, Y up. Export a reusable room without a character or motion."""

import math
import random
from math import cos, sin, tau
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

random.seed(428)
base = Path(__file__).resolve().parents[2]
output = base / "public/rooms/executive"
source = Path(__file__).parent / "source"
work = base / ".cache/executive"
work.mkdir(parents=True, exist_ok=True)
output.mkdir(parents=True, exist_ok=True)
if not bpy.app.background:
    raise RuntimeError("Run this generator in a separate background Blender process")
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = "Executive Prestige"
scene.unit_settings.system = "METRIC"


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


def material(name, color, rough=0.52, metal=0, emit=0, wood=False):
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
    if wood or name == "Espresso leather":
        normal_file = "nor_gl.jpg" if wood else "leather.jpg"
        n = nodes.new("ShaderNodeNormalMap")
        n.location = (-500, -200)
        n.inputs["Strength"].default_value = 0.36 if wood else 0.62
        link(texture(normal_file, -900, -200), n.inputs["Color"])
        bpy.data.images[normal_file].colorspace_settings.name = "Non-Color"
        link(n.outputs[0], shader["Normal"])
    if name in ("Petrol velvet", "Woven stone", "Linen"):
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = weave
        tex.location = (-900, -200)
        n = nodes.new("ShaderNodeNormalMap")
        n.location = (-500, -200)
        n.inputs["Strength"].default_value = 0.42 if name == "Woven stone" else 0.19
        link(tex.outputs[0], n.inputs["Color"])
        link(n.outputs[0], shader["Normal"])
    if name == "Skyline":
        link(texture("city.webp", -700, 0), shader["Emission Color"])
    return mat


walnut = material("Smoked walnut", "513635", 0.43, wood=True)
desk = material("Polished walnut", "bd8869", 0.39, wood=True)
oak = material("Parquet", "b59885", 0.54, wood=True)
bronze = material("Satin bronze", "d1a56e", 0.37, 0.78)
trim = material("Gunmetal", "393138", 0.29, 0.65)
wall = material("Petrol velvet", "214145", 0.85)
plaster = material("Linen", "d1beaa", 0.87)
carpet = material("Woven stone", "827269", 0.98)
hide = material("Espresso leather", "472d29", 0.43)
black = material("Ink", "131620", 0.46)
pages = material("Paper", "dccbb3", 0.85)
silver = material("Titanium", "847e7e", 0.27, 0.63)
light = material("Warm strip", "ffba65", 0.4, 0, 3.8)
glass = material("Fluted bronze", "674e43", 0.24, 0.4)
city = material("Skyline", "000000", 1, 0, 1.3)
leaves = [
    material("Foliage" + str(i), c, 0.68)
    for i, c in enumerate(["384b2f", "657835", "94a34a", "29391b"])
]
stem = material("Bark", "604330", 0.9)
groups = {}
parent = None


def empty(name, p, owner=None):
    ob = bpy.data.objects.new(name, None)
    scene.collection.objects.link(ob)
    ob.parent = owner
    ob.location = xyz(p)
    ob.empty_display_size = 0.08
    return ob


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


# Envelope, entry vestibule and full-height window.
box(trim, 1.12, -0.055, 2.34, 6.02, 0.08, 7.07)
for i in range(35):
    box(oak, 1.12, -0.01, -1.1 + i * 0.20, 6.02, 0.02, 0.198)
box(carpet, 0.59, 0.005, 4.34, 3.8, 0.01, 2.67)
box(plaster, 1, 3.05, 2.5, 6.8, 0.1, 7.6)
box(wall, 4.16, 1.5, 3.35, 0.08, 3, 5.22)
box(walnut, -1.94, 1.5, 2.06, 0.08, 3, 6.44)
box(wall, 0, 1.5, -1.1, 8, 3, 0.08)
box(plaster, 1.6, 1.5, -0.1, 0.08, 3, 1.8)
box(light, 0.3, 2.99, -0.1, 2, 0.01, 0.05)
box(city, -6, 0.84, 11.5, 32, 12.8, 0.025, angle=0.7854)
box(trim, -1.866, 1.5, 5.286, 0.118, 3, 0.048)
box(trim, -1.866, 0.055, 5.58, 0.118, 0.11, 0.63)
box(bronze, -1.80, 1.5, 5.286, 0.016, 3, 0.012)
for x in [-1.86, -0.7, 0.46, 1.62, 2.78, 4.1]:
    box(trim, x, 1.5, 5.89, 0.045, 3, 0.11)
    box(bronze, x, 1.5, 5.83, 0.012, 3, 0.01)
for h in [0.05, 2.93]:
    box(trim, 1, h, 5.9, 6.2, 0.1, 0.14)
# Panelled wall, shadow gaps and brass inlays.
for i in range(8):
    z = 1.08 + i * 0.56
    box(walnut if i > 4 else wall, -1.852, 1.5, z, 0.08, 2.99, 0.555)
    box(bronze, -1.808, 1.5, z - 0.28, 0.013, 3, 0.006)
box(bronze, -1.8, 0.06, 3.05, 0.022, 0.024, 4.45)
box(light, -1.73, 2.91, 3.35, 0.018, 0.018, 5.05)
box(walnut, -1.81, 2.98, 3.35, 0.36, 0.1, 5.05)
# Recessed acoustic panel between two tambour pilasters. Keep the area
# immediately behind the face quiet, with light grazing the outer edges.
box(trim, -1.79, 1.5, 4.48, 0.044, 2.95, 1.77)
box(wall, -1.759, 1.5, 4.48, 0.022, 2.82, 1.12, 0.009)
for side in (-1, 1):
    box(bronze, -1.742, 1.5, 4.48 + side * 0.565, 0.01, 2.83, 0.009)
    box(light, -1.75, 1.5, 4.48 + side * 0.583, 0.008, 2.81, 0.006)
    for j in range(9):
        z = 4.48 + side * (0.608 + j * 0.032)
        box(walnut, -1.734, 1.5, z, 0.061, 2.89, 0.023, 0.005)
for h in (0.086, 2.914):
    box(bronze, -1.742, h, 4.48, 0.01, 0.01, 1.14)

# Entry wall detailing, art and a pair of warm sconces.
for x in (-0.83, 0.772):
    box(trim, x, 1.52, 0.884, 0.064, 0.548, 0.034, 0.008)
    column(light, x, 1.32, 0.931, 0.018, 0.40)
    for y in (1.292, 1.72):
        column(bronze, x, y, 0.931, 0.024, 0.032)
for x in [1.16, 1.94, 2.72, 3.5]:
    box(bronze, x, 1.62, 0.87, 0.006, 2.73, 0.01)
for x in [-1.67, -1.59, -1.51, -1.43, -1.35, -1.27]:
    box(walnut, x, 1.61, 0.89, 0.046, 2.72, 0.053, 0.004)
# Framed bas-relief, layered ridgelines in patinated metal and a brass sun.
box(trim, 1.98, 1.535, 0.916, 1.475, 0.99, 0.058, 0.009)
box(bronze, 1.98, 1.535, 0.944, 1.455, 0.97, 0.014, 0.003)
box(plaster, 1.98, 1.535, 0.953, 1.431, 0.946, 0.008)
tube(bronze, (1.747, 1.748, 0.958), (1.747, 1.748, 0.966), 0.146, n=80)
patina = material("Verdigris", "527571", 0.63, 0.17)
for layer, mat in enumerate([patina, wall, trim]):
    points = []
    depth = 0.969 + layer * 0.009
    for j in range(97):
        u = j / 96
        h = 1.61 - 0.15 * layer + 0.105 * sin(6 * u + 2.4 * layer)
        h += 0.038 * sin(15 * u + layer) + 0.007 * cos(45 * u)
        points.extend([(1.265 + u * 1.43, y, depth) for y in (1.062, h)])
    mesh(mat, points, [(k, k + 2, k + 3, k + 1) for k in range(0, 192, 2)])
    for k in range(1, 193, 2):
        tube(bronze, points[k], points[k + 2], 0.003, n=5)

# Door leaf pivots about the jamb, with a separate latch marker.
empty("Spawn", (0, 0, 0))
empty("Seat", (-0.342, 0.473, 4.483))
empty("ArmLeft", (-0.162, 0.701, 4.198))
empty("ArmRight", (-0.162, 0.701, 4.768))
empty("Candidate", (1.71, 1.294, 4.483))
empty("Focus", (-0.33, 0.941, 4.483))
for x, w in [(-1.21, 1.43), (2.25, 3.73)]:
    box(wall, x, 1.5, 0.81, w, 3, 0.102)
    box(walnut, x, 0.125, 0.872, w, 0.25, 0.03)
    box(bronze, x, 0.25, 0.89, w, 0.009, 0.01)
box(wall, -0.055, 2.62, 0.81, 0.888, 0.76, 0.102)
for x in [-0.519, 0.413]:
    box(trim, x, 1.12, 0.81, 0.054, 2.24, 0.15)
    box(bronze, x, 1.12, 0.887, 0.014, 2.24, 0.01)
box(bronze, -0.053, 2.24, 0.81, 0.984, 0.045, 0.16)
parent = empty("Door", (-0.49, 0, 0.81))
door = parent
lever = empty("Lever", (0.82, 0.945, 0), door)
empty("Handle", (-0.065, 0.025, -0.065), lever)
box(glass, 0.434, 1.11, 0, 0.868, 2.22, 0.028)
for i in range(48):
    box(glass, 0.055 + i * 0.016, 1.11, 0.017, 0.008, 2.11, 0.008, 0.002)
    box(glass, 0.055 + i * 0.016, 1.11, -0.017, 0.009, 2.11, 0.008, 0.003)
for x in [0.023, 0.845]:
    box(bronze, x, 1.11, 0, 0.046, 2.22, 0.045, 0.003)
for y in [0.03, 2.19]:
    box(bronze, 0.434, y, 0, 0.8, 0.06, 0.045, 0.003)
for y in (0.15, 1.05, 2.02):
    column(bronze, 0.008, y, 0.025, 0.014, 0.105, n=12)
for sign in (-1, 1):
    parent = door
    box(trim, 0.82, 0.945, sign * 0.025, 0.06, 0.14, 0.018, 0.005)
    tube(bronze, (0.82, 0.945, 0), (0.82, 0.945, sign * 0.058), 0.018)
    tube(bronze, (0.82, 0.945, sign * 0.031), (0.82, 0.945, sign * 0.041), 0.029, n=24)
    parent = lever
    box(bronze, -0.075, 0, sign * 0.063, 0.178, 0.028, 0.029, 0.009)
    box(trim, -0.081, 0, sign * 0.078, 0.14, 0.009, 0.002, 0.0008)
parent = None

# Warm, shallow vestibule visible through the open leaf.
for i in range(12):
    box(walnut, -1.8 + 0.286 * i, 1.48, -1.04, 0.281, 2.96, 0.037)
for y in [0.16, 2.44]:
    box(bronze, -0.2, y, -1.01, 3.6, 0.012, 0.02)
box(trim, 0.38, 1.48, -0.98, 0.83, 0.92, 0.065, 0.008)
box(plaster, 0.38, 1.48, -0.941, 0.795, 0.885, 0.02)
for i, c in enumerate([wall, stem, bronze]):
    box(
        c,
        0.15 + i * 0.235,
        1.38 + i * 0.083,
        -0.92,
        0.204,
        0.45 + 0.09 * sin(i * 4),
        0.018,
    )
# Library and illuminated display niches.
box(walnut, -1.789, 1.38, 3.075, 0.038, 2.72, 0.864)
# Dark reveal behind the books, with shallow ribs catching the shelf lights.
for j in range(24):
    box(walnut, -1.761, 1.56, 2.691 + 0.0334 * j, 0.018, 1.90, 0.029, 0.003)
for z in (2.64, 3.51):
    box(walnut, -1.623, 1.38, z, 0.38, 2.72, 0.055, 0.004)
    box(bronze, -1.425, 1.38, z, 0.008, 2.72, 0.012)
for i in range(2):
    box(walnut, -1.615, 0.302, 2.86 + i * 0.434, 0.38, 0.565, 0.43, 0.006)
for h in [0.6, 1.07, 1.54, 2.01, 2.48, 2.74]:
    box(walnut, -1.62, h, 3.075, 0.41, 0.044, 0.87, 0.004)
    box(bronze, -1.411, h, 3.075, 0.012, 0.01, 0.87)
    box(light, -1.435, h - 0.028, 3.075, 0.038, 0.012, 0.804)
# Hardbacks have separate boards, a recessed page block and raised spine bands.
library = random.Random(32)
claret = material("Oxblood", "693333", 0.48)
indigo = material("Indigo", "223451", 0.6)
for z, h, count in [(2.715, 0.623, 8), (3.14, 1.563, 7), (2.72, 2.033, 13)]:
    for j in range(count):
        size = library.uniform(0.21, 0.32)
        thickness = library.uniform(0.026, 0.05)
        z += thickness * 0.5
        cover = library.choice([indigo, wall, hide, claret, black, plaster])
        front = library.uniform(-1.501, -1.458)
        mid = h + size / 2
        box(pages, front - 0.092, mid, z, 0.163, size - 0.008, thickness - 0.005)
        for side in [-1, 1]:
            box(
                cover,
                front - 0.09,
                mid,
                z + side * (thickness / 2 - 0.0015),
                0.18,
                size,
                0.003,
            )
        box(cover, front - 0.003, mid, z, 0.011, size, thickness, 0.004)
        for yy in [0.02, 0.027, size - 0.022]:
            box(bronze, front + 0.003, h + yy, z, 0.001, 0.002, thickness * 0.86)
        for line in range(3):
            box(
                bronze,
                front + 0.003,
                mid + line * 0.008,
                z,
                0.001,
                0.002,
                thickness * library.uniform(0.34, 0.72),
            )
        z += thickness * 0.5 + 0.003
for i, cover in enumerate([hide, wall, claret]):
    y = 1.564 + i * 0.047
    box(pages, -1.575, y + 0.022, 2.872, 0.173, 0.038, 0.288)
    for edge in [0, 0.042]:
        box(cover, -1.575, y + edge, 2.872, 0.18, 0.004, 0.297)
    box(cover, -1.575, y + 0.022, 2.727, 0.18, 0.046, 0.011, 0.004)
for z in [2.859, 3.291]:
    box(bronze, -1.416, 0.536, z, 0.027, 0.006, 0.104, 0.002)
# Cast bronze trefoil on a black plinth.
box(black, -1.585, 1.121, 3.08, 0.18, 0.055, 0.31, 0.008)


def knot(t):
    return (
        -1.58 + 0.056 * sin(3 * t),
        1.301 + 0.052 * (cos(t) - 2 * cos(2 * t)),
        3.07 + 0.055 * (sin(t) + 2 * sin(2 * t)),
    )


# Parallel rings give the continuous sculpture a seamless specular highlight.
rings = []
faces = []
for i in range(128):
    t = tau * i / 128
    center = Vector(knot(t))
    tangent = (Vector(knot(t + 0.001)) - Vector(knot(t - 0.001))).normalized()
    u = tangent.cross(Vector((1, 0, 0))).normalized()
    v = tangent.cross(u)
    for j in range(12):
        rings.append(center + 0.021 * (u * cos(j * tau / 12) + v * sin(j * tau / 12)))
        a = i * 12 + j
        b = i * 12 + (j + 1) % 12
        faces.append((a, b, (b + 12) % 1536, (a + 12) % 1536))
mesh(bronze, rings, faces, smooth=True)
column(bronze, -1.56, 0.625, 3.326, 0.084, 0.024)
column(bronze, -1.56, 0.648, 3.326, 0.021, 0.185)
column(light, -1.56, 0.813, 3.326, 0.122, 0.019)
column(bronze, -1.56, 0.831, 3.326, 0.129, 0.078, 0.086)
column(bronze, -1.56, 0.909, 3.326, 0.086, 0.018, 0.04)
# Swivel chair.
parent = empty("Chair", (0, 0, 0))
x, z = -0.342, 4.483
column(trim, x, 0.055, z, 0.053, 0.36)
for i in range(5):
    a = i * tau / 5
    end = (x + 0.284 * cos(a), 0.07, z + 0.284 * sin(a))
    tube(trim, (x, 0.132, z), end, 0.033, 0.018)
    column(black, end[0], 0.012, end[2], 0.033, 0.055)
box(hide, x + 0.045, 0.413, z, 0.49, 0.12, 0.532, 0.047)
box(hide, x - 0.211, 0.834, z, 0.102, 0.916, 0.603, 0.046, tilt=0.103)
# Individually rolled leather channels, side bolsters and raised piping.
piping = material("Saddle welt", "956645", 0.54)
for j in range(-3, 4):
    box(hide, x - 0.157, 0.81, z + j * 0.071, 0.052, 0.56, 0.07, 0.022, tilt=0.103)
box(hide, x - 0.185, 1.188, z, 0.112, 0.218, 0.59, 0.049, tilt=0.103)
for side in (-1, 1):
    edge = z + side * 0.274
    box(hide, x - 0.151, 0.804, edge, 0.102, 0.59, 0.071, 0.032, tilt=0.103)
    tube(piping, (x - 0.075, 0.539, edge), (x - 0.129, 1.063, edge), 0.0023)
    tube(piping, (x - 0.133, 1.146, edge), (x - 0.142, 1.235, edge), 0.002)
tube(piping, (x - 0.133, 1.145, z - 0.27), (x - 0.133, 1.145, z + 0.27), 0.002)
for sign in (-1, 1):
    box(bronze, x + 0.055, 0.562, z + sign * 0.272, 0.047, 0.238, 0.028, 0.009)
    box(hide, x + 0.1, 0.674, z + sign * 0.285, 0.348, 0.054, 0.09, 0.021)
    box(bronze, x + 0.1, 0.646, z + sign * 0.285, 0.316, 0.006, 0.081, 0.002)
parent = None
empty("DeskFocus", (0.914, 0.79, 4.483))
empty("Window", (0.2, 1.8, 5.94))
# Desk, inlaid edge and personal effects.
for side in [-1, 1]:
    box(walnut, 0.706, 0.366, z + side * 0.88, 0.796, 0.705, 0.204, 0.015)
    box(bronze, 0.706, 0.034, z + side * 0.88, 0.758, 0.052, 0.186, 0.004)
box(desk, 0.666, 0.733, z, 0.917, 0.07, 2.117, 0.015)
box(bronze, 0.666, 0.724, z, 0.922, 0.006, 2.12, 0.002)
box(hide, 0.47, 0.772, z, 0.37, 0.008, 0.72, 0.003)
box(hide, 0.493, 0.780, z, 0.207, 0.006, 0.309, 0.002, angle=0.04)
box(pages, 0.494, 0.7915, z, 0.204, 0.017, 0.303, 0.003, angle=0.04)
box(hide, 0.492, 0.803, z, 0.21, 0.006, 0.31, 0.002, angle=0.04)
tube(black, (0.412, 0.783, z + 0.228), (0.544, 0.783, z + 0.251), 0.007)
tube(bronze, (0.544, 0.783, z + 0.251), (0.568, 0.783, z + 0.255), 0.007, 0.001)
# Desk accessories. Keep all parts of the laptop in the same local frame.
thread = material("Stitch", "b1865d", 0.8)
for i in range(55):
    for edge in [0.296, 0.644]:
        box(thread, edge, 0.777, z - 0.342 + i * 0.0126, 0.0012, 0.0006, 0.007)
for i in range(27):
    for edge in [-0.349, 0.349]:
        box(thread, 0.307 + i * 0.0126, 0.777, z + edge, 0.007, 0.0006, 0.0012)
for i in range(4):
    box(stem, 0.5963, 0.786 + i * 0.0027, z + 0.004, 0.0008, 0.0005, 0.293, angle=0.04)
box(hide, 0.5, 0.808, z - 0.094, 0.214, 0.004, 0.024, 0.001, angle=0.04)
box(bronze, 0.54, 0.812, z - 0.092, 0.016, 0.004, 0.025, 0.001, angle=0.04)
tube(bronze, (0.41, 0.782, z + 0.228), (0.423, 0.782, z + 0.23), 0.008)
tube(bronze, (0.408, 0.791, z + 0.228), (0.456, 0.791, z + 0.236), 0.002)
angle = 0.39


def laptop(mat, a, h, b, w, height, d, bevel=0, tilt=0):
    box(
        mat,
        0.451 + a * cos(angle) - b * sin(angle),
        h,
        z + 0.556 + a * sin(angle) + b * cos(angle),
        w,
        height,
        d,
        bevel,
        angle=angle,
        tilt=tilt,
    )


laptop(silver, 0, 0.778, 0, 0.215, 0.016, 0.312, 0.005)
laptop(trim, 0, 0.771, 0, 0.208, 0.005, 0.305, 0.002)
laptop(black, 0.037, 0.786, 0, 0.101, 0.002, 0.277, 0.001)
laptop(trim, -0.063, 0.786, 0, 0.078, 0.001, 0.131)
laptop(silver, -0.063, 0.7866, 0, 0.076, 0.001, 0.129)
for row in range(6):
    widths = (
        [1.4, 1, 1.4, 6.2, 1.4, 1, 1.6]
        if row == 0
        else [1 + row % 3 * 0.36] + [1] * 12 + [2 - row % 3 * 0.36]
    )
    edge = -0.135
    for units in widths:
        width = 0.018 * units
        laptop(
            trim,
            -0.004 + row * 0.016,
            0.7878,
            edge + width / 2,
            0.014,
            0.0026,
            width - 0.0018,
            0.001,
        )
        edge += width
for side in [-1, 1]:
    laptop(black, 0.101, 0.789, 0.102 * side, 0.013, 0.012, 0.069, 0.004)
    for i in range(3):
        laptop(
            black, 0.076 - i * 0.022, 0.779, 0.156 * side, 0.012, 0.004, 0.002, 0.0007
        )
laptop(silver, 0.133, 0.881, 0, 0.009, 0.199, 0.312, 0.004, -0.30)
laptop(black, 0.127, 0.883, 0, 0.004, 0.194, 0.308, 0.001, -0.30)
screen = material("Display", "182735", 0.23, 0, 0.42)
laptop(screen, 0.124, 0.884, 0, 0.001, 0.177, 0.296, 0, -0.30)
laptop(trim, 0.150, 0.974, 0, 0.002, 0.004, 0.005, 0, -0.30)
# A leather coaster with a turned metal lip anchors the tumbler.
column(hide, 0.46, 0.769, z - 0.496, 0.061, 0.004, n=48)
column(bronze, 0.46, 0.771, z - 0.496, 0.062, 0.001, n=48)
crystal = material("Crystal", "dce9f0", 0.09, 0.22)
crystal.node_tree.nodes.get("Principled BSDF").inputs["Alpha"].default_value = 0.15
column(crystal, 0.46, 0.773, z - 0.496, 0.038, 0.131, 0.044, n=64)
# Faceted foot and rolled lip of the tumbler.
for j in range(24):
    angle = j * tau / 24
    start = (0.46 + 0.038 * cos(angle), 0.775, z - 0.496 + 0.038 * sin(angle))
    end = (0.46 + 0.039 * cos(angle), 0.801, z - 0.496 + 0.039 * sin(angle))
    tube(crystal, start, end, 0.0025, 0.0005, n=5)
column(crystal, 0.46, 0.781, z - 0.496, 0.037, 0.068, 0.041, n=64)
for y, r in [(0.904, 0.044), (0.849, 0.041), (0.778, 0.038)]:
    for i in range(32):

        def rim(t, r=r, y=y):
            return (0.46 + r * cos(t), y, z - 0.496 + r * sin(t))

        tube(crystal, rim(i * tau / 32), rim((i + 1) * tau / 32), 0.00085, n=5)

# Indoor olive. Individual folded leaves intercept sunlight and cast shadows.
x, z = -1.07, 5.428
column(bronze, x, 0.008, z, 0.153, 0.434, 0.179, 48)
column(stem, x, 0.443, z, 0.165, 0.004)


# Curved olive boughs with paired, tapered leaves and a low mineral top dressing.
rng = random.Random(984)
column(bronze, x, 0.436, z, 0.182, 0.009, n=48)
column(stem, x, 0.446, z, 0.17, 0.004)
for i in range(99):
    a = rng.uniform(0, tau)
    r = 0.16 * math.sqrt(rng.random())
    column(
        rng.choice([stem, trim, hide]),
        x + r * cos(a),
        0.449,
        z + r * sin(a),
        rng.uniform(0.006, 0.016),
        rng.uniform(0.005, 0.014),
        0.004,
        n=5,
    )


def branch(start, direction, length, width, depth):
    tip = start
    for segment in range(3):
        direction = (
            direction
            + Vector((rng.uniform(-0.22, 0.22), 0.17, rng.uniform(-0.22, 0.22)))
        ).normalized()
        nxt = tip + direction * (length / 3)
        tube(
            stem,
            tip,
            nxt,
            width * (1 - segment * 0.16),
            width * (0.84 - segment * 0.16),
            n=6,
        )
        tip = nxt
        if segment == 0:
            continue
        if depth:
            angle = rng.uniform(0, tau)
            for j in range(2 if segment == 2 else 1):
                az = angle + j * 2.65
                branch(
                    tip,
                    (
                        direction * 0.57
                        + Vector((cos(az), rng.uniform(-0.24, 0.9), sin(az)))
                    ).normalized(),
                    length * rng.uniform(0.56, 0.81),
                    width * 0.53,
                    depth - 1,
                )
        else:
            for i in range(5):
                t = i * 2.4 + rng.random()
                origin = tip - direction * (i * 0.009)
                vec = Vector((cos(t), rng.uniform(-0.63, 0.98), sin(t))) * rng.uniform(
                    0.058, 0.104
                )
                span = Vector((-sin(t), rng.uniform(-0.6, 0.6), cos(t))) * rng.uniform(
                    0.01, 0.017
                )
                verts = [origin]
                for fraction in [0.25, 0.58, 0.82]:
                    mid = (
                        origin
                        + vec * fraction
                        + Vector((0, 0.009 * sin(fraction * math.pi), 0))
                    )
                    edge = span * sin(fraction * math.pi) ** 0.72
                    verts.extend([mid - edge, mid + edge])
                verts.append(origin + vec)
                mesh(
                    rng.choice(leaves),
                    verts,
                    [(0, 1, 2), (1, 3, 4, 2), (3, 5, 6, 4), (5, 7, 6)],
                    smooth=True,
                )


olive = empty("Olive", (x, 0.448, z))
parent = olive
for i in range(4):
    a = i * 2.4
    branch(
        Vector((x, 0.448, z)),
        Vector((cos(a) * 0.29, 1, sin(a) * 0.29)),
        0.394 + i * 0.035,
        0.017,
        3,
    )

parent = None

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
    if mat in (oak, walnut, desk, city, hide, carpet, wall, plaster):
        uv = data.uv_layers.new()
        for poly in data.polygons:
            for idx in poly.loop_indices:
                a, b, c = data.vertices[data.loops[idx].vertex_index].co
                if mat == city:
                    coord = (
                        0.5 - (a + 6 - b - 11.5) * 0.7071 / 32,
                        0.5 + (c - 0.84) / 12.8,
                    )
                elif abs(poly.normal.z) > 0.6:
                    coord = (a * 0.62, b * 0.62)
                else:
                    coord = ((a + b) * 0.46, c * 0.46)
                scale = 4 if mat in (hide, carpet) else 7 if mat in (wall, plaster) else 1
                uv.data[idx].uv = tuple(value * scale for value in coord)
    if smooth:
        for poly in data.polygons:
            poly.use_smooth = len(poly.vertices) == 4
    ob = bpy.data.objects.new(mat.name, data)
    scene.collection.objects.link(ob)
    ob.parent = owner
    if owner == olive:
        ob.location = -olive.location
    data.materials.append(mat)
    if bevel:
        for poly in data.polygons:
            poly.use_smooth = True
        ob.modifiers.new("Face normals", "WEIGHTED_NORMAL")

# Precompute soft ambient contact on the high-visibility horizontal planes.
# A second UV set is not needed. Rasterize occlusion into vertex colour.
verts, faces = [], []
for obj in scene.objects:
    if obj.type != "MESH" or obj.parent or obj.data.materials[0] in (city, light):
        continue
    start = len(verts)
    verts.extend(v.co.copy() for v in obj.data.vertices)
    faces.extend(tuple(start + i for i in face.vertices) for face in obj.data.polygons)
tree = BVHTree.FromPolygons(verts, faces)
directions = []
for i in range(32):
    u = (i + 0.5) / 32
    directions.append(
        Vector(
            (math.sqrt(u) * cos(i * 2.4), math.sqrt(u) * sin(i * 2.4), math.sqrt(1 - u))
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
        factor = 0.62 * (4 if mat in (hide, carpet) else 1)
        uv.data[idx].uv = (a * factor, b * factor)
    data.materials.append(mat)
    ob = bpy.data.objects.new("Contact " + mat.name, data)
    scene.collection.objects.link(ob)


contact_surface(carpet, 0.59, 0.0106, 4.34, 3.8, 2.67, 68, 50, 0.54)
contact_surface(desk, 0.666, 0.7685, 4.483, 0.886, 2.084, 39, 91, 0.15)
contact_surface(hide, 0.47, 0.7765, 4.483, 0.363, 0.71, 24, 57, 0.065)
for h in [0.6, 1.07, 1.54, 2.01]:
    contact_surface(walnut, -1.60, h + 0.0226, 3.075, 0.35, 0.805, 11, 26, 0.16)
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
    active = next((obj for obj in objects if obj.data.has_custom_normals), objects[0])
    with bpy.context.temp_override(active_object=active, selected_editable_objects=objects):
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


lamp("Sunlit window", (1.78, 2.61, 5.78), (-0.6, 0.65, 4.26), 310, 0.86, (1, 0.68, 0.4))
lamp("Bounce", (1.2, 2.37, 3.1), (-0.32, 1.15, 4.48), 95, 2, (0.78, 0.87, 1))
for h in (1, 1.49, 1.93):
    lamp("Shelf", (-1.462, h, 3.08), (-1.75, h - 0.18, 3.08), 3, 0.34, (1, 0.51, 0.16))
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
bpy.ops.wm.save_as_mainfile(filepath=str(work / "executive.blend"), compress=True)
