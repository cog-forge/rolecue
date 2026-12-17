import math
import random
from itertools import pairwise
from math import cos, sin, tau

import bpy
import builder
from builder import anchor, box, column, empty, lamp, material, mesh, source, tube
from mathutils import Vector


# Pale rift-cut oak. Preserve the grain in the albedo and the microsurface.
def veneer():
    mat = material("White oak", "edc596")
    graph = mat.node_tree
    bsdf = graph.nodes.get("Principled BSDF")
    for i, (file, slot) in enumerate(
        [("diff", "Base Color"), ("rough", "Roughness"), ("nor_gl", "Normal")]
    ):
        tex = graph.nodes.new("ShaderNodeTexImage")
        tex.location = (-850, 300 - i * 320)
        tex.image = bpy.data.images.load(str(source / f"white_oak_{file}.jpg"))
        if i:
            tex.image.colorspace_settings.name = "Non-Color"
        out = tex.outputs[0]
        if i == 2:
            normal = graph.nodes.new("ShaderNodeNormalMap")
            normal.location = (-500, -350)
            normal.inputs["Strength"].default_value = 0.28
            graph.links.new(out, normal.inputs["Color"])
            out = normal.outputs[0]
        graph.links.new(out, bsdf.inputs[slot])
    return mat


random.seed(729)
oak = desk = veneer()
bronze = material("Brushed alloy", "bfc7cd", 0.32, 0.79)
trim = material("Powder graphite", "252d36", 0.38, 0.28)
wall = material("Baltic felt", "20405a", 0.91, fabric=0.36)
plaster = material("Porcelain", "efede8", 0.63)
carpet = material("Heather", "99a9b3", 0.94, fabric=0.5)
hide = material("Ocean", "203853", 0.55, leather=True)
black = material("Ink", "121a20", 0.45)
pages = material("Paper", "ede9dc", 0.84)
silver = material("Satin alloy", "acb2bc", 0.32, 0.7)
light = material("Opal", "fff4dc", 0.4, 0, 2.4)
glass = material("Low iron", "bfe4ef", 0.12, 0.23)
glass.node_tree.nodes.get("Principled BSDF").inputs["Alpha"].default_value = 0.074
city = material("Campus", "000000", 1, 0, 1.45, sky="campus.webp")
accent = material("Ultramarine", "2555dc", 0.36)
teal = material("Lagoon", "10b9bf", 0.46)
orange = material("Saffron", "ff8641", 0.45)
glow = material("Edge light", "95eeff", 0.32, 0, 2.5)
leaves = [
    material("Leaf" + str(i), c, 0.63)
    for i, c in enumerate(["235142", "48814e", "89ad51", "144138"])
]
stem = material("Stem", "64472e", 0.82)

# A wraparound facade, with a small setback for the solar fins.
box(trim, 1.12, -0.054, 2.34, 6.04, 0.08, 7.08)
for i in range(10):
    box(oak, 1.12, -0.01, -0.75 + i * 0.702, 6.04, 0.02, 0.701)
box(carpet, 0.59, 0.005, 4.34, 3.8, 0.01, 2.67)
box(plaster, 1, 3.05, 2.5, 6.8, 0.1, 7.6)
box(plaster, 4.16, 1.5, 3.35, 0.08, 3, 5.22)
box(plaster, 0, 1.5, -1.1, 8, 3, 0.08)
box(light, 0.3, 2.99, -0.1, 2, 0.01, 0.05)
box(city, -6, 0.84, 11.5, 32, 12.8, 0.025, angle=0.7854)
for x in [-1.89, -0.64, 0.61, 1.86, 3.11, 4.12]:
    box(trim, x, 1.5, 5.89, 0.043, 3, 0.11, 0.003)
    box(bronze, x, 1.5, 5.83, 0.013, 3, 0.01)
for h in [0.055, 2.94]:
    box(trim, 1.1, h, 5.9, 6.1, 0.11, 0.14)
    box(trim, -1.89, h, 5.32, 0.14, 0.11, 1.15)
box(glass, 1.1, 1.5, 5.9, 6, 0.004 + 2.84, 0.009)
box(glass, -1.89, 1.5, 5.32, 0.009, 2.89, 1.14)
for y in [0.18, 0.98]:
    box(bronze, 1.1, y, 6.52, 6.1, 0.025, 0.045)
    box(bronze, -2.44, y, 5.54, 0.045, 0.025, 2.01)
for i in range(12):
    box(bronze, -1.9 + i * 0.545, 0.5, 6.52, 0.019, 1, 0.031)
# Sculpted oak fins over a dark acoustic backing, and recessed wash lighting.
box(wall, -1.95, 1.5, 1.82, 0.12, 3, 5.88)
for i in range(26):
    z = 4.745 - i * 0.039
    depth = 0.078 + 0.034 * cos(i * 0.28)
    box(oak, -1.89 + depth / 2, 1.5, z, depth, 2.98, 0.027, 0.003)
box(trim, -1.87, 1.5, 4.79, 0.13, 3, 0.049)
box(light, -1.794, 1.5, 3.736, 0.016, 2.93, 0.009)
for k in range(7):
    box(wall, -1.873, 1.5, 3.51 - 0.434 * k, 0.029, 2.97, 0.43, 0.005)
box(light, -1.81, 2.94, 2.33, 0.018, 0.025, 2.77)
# Frequency sculpture. A continuous blue-to-mint crest of ceramic fins.
for i in range(31):
    t = i / 30
    z = 3.62 - 1.36 * t
    h = 0.063 + (0.32 + 0.23 * cos(12 * t)) * sin(math.pi * t) ** 0.7
    y = 1.32 + 0.126 * sin(7 * t - 0.4)
    m = (glow, teal, teal, accent, accent, teal, glow)[i // 5]
    box(m, -1.812, y, z, 0.052, h, 0.027, 0.012)
    box(trim, -1.844, y, z, 0.033, 0.04, 0.015)
# Floating credenza, flush fronts, recessed toe and finger pulls.
box(trim, -1.65, 0.16, 2.89, 0.36, 0.3, 1.97, 0.015)
box(oak, -1.60, 0.419, 2.89, 0.51, 0.57, 2.17, 0.013)
for j in range(4):
    z = 2.085 + 0.537 * j
    box(plaster, -1.329, 0.414, z, 0.032, 0.523, 0.528, 0.006)
    box(trim, -1.311, 0.639, z, 0.008, 0.009, 0.165, 0.002)
box(light, -1.411, 0.129, 2.89, 0.012, 0.009, 2.05)
# Studio monitor pair with spun metal cones, a central network receiver and indicators.
for z in (2.04, 3.66):
    box(trim, -1.566, 0.857, z, 0.185, 0.305, 0.181, 0.018)
    for h, r in ((0.809, 0.068), (0.943, 0.033)):
        for x, rad, mat in (
            (-1.48, r, black),
            (-1.466, r * 0.86, bronze),
            (-1.461, r * 0.74, trim),
            (-1.458, r * 0.35, black),
        ):
            tube(mat, (x, h, z), (x + 0.008, h, z), rad, n=36)
box(bronze, -1.54, 0.754, 2.83, 0.28, 0.092, 0.48, 0.012)
box(black, -1.397, 0.754, 2.83, 0.009, 0.072, 0.455, 0.003)
for j in range(6):
    box(glow, -1.391, 0.75, 2.7 + j * 0.014, 0.004, 0.004, 0.006)
tube(silver, (-1.397, 0.754, 2.99), (-1.378, 0.754, 2.99), 0.023, n=36)

# Print samples on the cabinet and a glazed pot of echeveria.
for i, m in enumerate((wall, pages, orange)):
    y = 0.719 + i * 0.03
    angle = (0.04, -0.07, 0.024)[i]
    box(m, -1.556, y, 3.281, 0.227, 0.029, 0.299, 0.003, angle=angle)
    box(pages, -1.551, y, 3.281, 0.218, 0.021, 0.29, 0.002, angle=angle)
    for j in range(2):
        box(bronze, -1.441, y, 3.184 + j * 0.019, 0.003, 0.02, 0.003, angle=angle)
column(plaster, -1.55, 0.793, 3.29, 0.065, 0.108, 0.083, 40)
column(stem, -1.55, 0.899, 3.29, 0.078, 0.004)
for i in range(44):
    a = i * 2.4
    t = i / 44
    length = 0.034 + t * 0.071
    mid = Vector((-1.55, 0.90, 3.29))
    v = Vector((cos(a), 0, sin(a)))
    d = Vector((-sin(a), 0, cos(a)))
    ridge = mid + v * (length * 0.61) + Vector((0, 0.089 - 0.067 * t, 0))
    edge = ridge + Vector((0, 0.012, 0))
    mesh(
        leaves[i % 4],
        [
            mid,
            edge + d * 0.018,
            ridge,
            edge - d * 0.018,
            mid + v * length + Vector((0, 0.137 - 0.101 * t, 0)),
        ],
        [(0, 1, 2), (0, 2, 3), (1, 4, 2), (2, 4, 3)],
    )
# Ceiling islands, micro-slatted service channel and suspended dual light rings.
for i in range(24):
    box(oak, -1.8 + i * 0.245, 2.945, 3.37, 0.052, 0.11, 4.99, 0.006)
for cx, cz, r, h in ((0.72, 4.48, 0.77, 2.48), (1.99, 2.44, 0.46, 2.61)):
    for i in range(64):
        a = (i + 0.5) * tau / 64
        for y, mat in ((h, trim), (h - 0.03, light)):
            box(
                mat,
                cx + r * cos(a),
                y,
                cz + r * sin(a),
                0.038,
                0.05 if mat == trim else 0.011,
                r * tau / 64 + 0.001,
                angle=a,
            )
        if i % 16 == 0:
            column(trim, cx + r * cos(a), h, cz + r * sin(a), 0.003, 3 - h, n=6)

# Vestibule behind the glass door with a coved light, painted relief and low bench.
box(wall, 0, 1.5, -1.042, 3.82, 2.98, 0.03)
for i in range(38):
    x = -1.75 + i * 0.093
    h = 1.34 + 0.22 * sin(4 * x) + 0.1 * cos(8 * x)
    box(oak, x, h / 2, -0.976, 0.072, h, 0.08, 0.006)
    box(light, x, h, -0.976, 0.068, 0.008, 0.07, 0.003)
box(trim, 0, 0.214, -0.783, 2.85, 0.421, 0.385, 0.034)
box(wall, 0, 0.457, -0.777, 2.92, 0.096, 0.449, 0.04)
box(light, 0, 2.77, -0.94, 3.38, 0.041, 0.071, 0.013)
# Door and adjacent glazed brainstorming bay.
anchor("Spawn")
anchor("Seat")
anchor("ArmLeft")
anchor("ArmRight")
anchor("Candidate")
anchor("Focus")

box(plaster, -1.21, 1.5, 0.81, 1.43, 3, 0.102)
box(plaster, -0.055, 2.62, 0.81, 0.888, 0.76, 0.102)
box(trim, 2.25, 1.5, 0.81, 3.73, 3, 0.08)
box(plaster, 2.25, 1.5, 0.86, 3.68, 2.86, 0.025)
box(glass, 2.25, 1.5, 0.91, 3.66, 2.88, 0.012)
for x in (0.46, 1.68, 2.9, 4.10):
    box(trim, x, 1.5, 0.91, 0.028, 3, 0.07)
for i in range(8):
    box(oak, -1.78 + i * 0.093, 1.5, 0.89, 0.036, 2.99, 0.062, 0.005)


# Inlaid, extruded wayfinding on the corridor and the interview side of the door.
def sign_text(label, location, size, mat, reverse=False):
    data = bpy.data.curves.new(label, "FONT")
    data.body = label
    data.align_x = "CENTER"
    data.align_y = "CENTER"
    data.size = size
    data.extrude = 0.001 if size > 0.06 else 0
    data.resolution_u = 4
    data.materials.append(mat)
    obj = bpy.data.objects.new(label, data)
    builder.scene.collection.objects.link(obj)
    obj.location = builder.xyz(location)
    obj.rotation_euler = (math.pi / 2, 0, math.pi if reverse else 0)
    with bpy.context.temp_override(
        object=obj, active_object=obj, selected_editable_objects=[obj]
    ):
        bpy.ops.object.convert(target="MESH")
    # Keep the BVH in world coordinates.
    obj.data.transform(obj.matrix_world)
    obj.location = (0, 0, 0)
    obj.rotation_euler = (0, 0, 0)


for flip in (False, True):
    depth = 0.867 if not flip else 0.753
    sign_text("04", (-0.861, 1.586, depth), 0.236, wall, flip)
    sign_text("FOCUS ROOM", (-0.861, 1.449, depth), 0.044, trim, flip)
    box(teal, -0.861, 1.386, depth, 0.293, 0.009, 0.004)
sign_text("DESIGN   /   LAB", (-0.65, 1.831, -1.017), 0.117, plaster)
box(trim, 0.63, 1.35, 0.94, 0.211, 0.294, 0.035, 0.013)
box(black, 0.63, 1.35, 0.961, 0.187, 0.268, 0.009, 0.003)
box(glow, 0.63, 1.443, 0.967, 0.142, 0.009, 0.002)
sign_text("RESERVED", (0.63, 1.396, 0.969), 0.025, glow)
sign_text("10:00", (0.63, 1.33, 0.969), 0.044, plaster)
sign_text("INTERVIEW", (0.63, 1.26, 0.969), 0.019, plaster)
# Diagram etched in the writable wall, with connected tracks and sticky notes.
for i, labels in enumerate(
    [
        ("PLAN", "Scope", "Goals", "Risks"),
        ("DESIGN", "Flow", "Wire", "Visual"),
        ("BUILD", "API", "Web", "Data"),
        ("TEST", "Unit", "E2E", "Load"),
        ("SHIP", "Beta", "Pilot", "Live"),
        ("LEARN", "Usage", "Survey", "Review"),
    ]
):
    x = 0.997 + i * 0.49
    sign_text(labels[0], (x, 1.97, 0.941), 0.048, wall)
    box(trim, x, 1.89, 0.937, 0.437, 0.004, 0.002)
    for j, label in enumerate(labels[1:]):
        h = 1.744 - 0.211 * j + 0.018 * cos(i + j)
        m = (wall, teal, accent)[(i + j) % 3]
        box(m, x, h, 0.937, 0.216, 0.146, 0.004, 0.001)
        sign_text(label, (x, h, 0.941), 0.036, plaster)
        box(orange, x - 0.076, h + 0.062, 0.941, 0.024, 0.005, 0.002)
box(bronze, 2.1, 0.924, 0.992, 2.51, 0.024, 0.123, 0.004)
for j, m in enumerate((trim, accent, orange)):
    tube(m, (1.3 + j * 0.18, 0.95, 1.01), (1.445 + j * 0.18, 0.95, 1.01), 0.012)
for x in [-0.519, 0.413]:
    box(trim, x, 1.12, 0.81, 0.054, 2.24, 0.15)
    box(bronze, x, 1.12, 0.887, 0.014, 2.24, 0.01)
box(bronze, -0.053, 2.24, 0.81, 0.984, 0.045, 0.16)
builder.parent = anchor("Door")
door = builder.parent
lever = anchor("Lever", door)
anchor("Handle", lever)
box(glass, 0.434, 1.11, 0, 0.868, 2.22, 0.028)

for i in range(8):
    box(plaster, 0.434, 0.916 + 0.058 * i, 0.017, 0.785, 0.025, 0.002)
for x in [0.023, 0.845]:
    box(bronze, x, 1.11, 0, 0.046, 2.22, 0.045, 0.003)
for y in [0.03, 2.19]:
    box(bronze, 0.434, y, 0, 0.8, 0.06, 0.045, 0.003)
for y in (0.15, 1.05, 2.02):
    column(bronze, 0.008, y, 0.025, 0.014, 0.105, n=12)
for sign in (-1, 1):
    builder.parent = door
    box(trim, 0.82, 0.945, sign * 0.025, 0.06, 0.14, 0.018, 0.005)
    tube(bronze, (0.82, 0.945, 0), (0.82, 0.945, sign * 0.058), 0.018)
    tube(bronze, (0.82, 0.945, sign * 0.031), (0.82, 0.945, sign * 0.041), 0.029, n=24)
    builder.parent = lever
    box(bronze, -0.075, 0, sign * 0.063, 0.178, 0.028, 0.029, 0.009)
    box(trim, -0.081, 0, sign * 0.078, 0.14, 0.009, 0.002, 0.0008)
builder.parent = None
# Swivel chair.
builder.parent = anchor("Chair")
x, z = -0.342, 4.483
column(trim, x, 0.055, z, 0.053, 0.36)
for i in range(5):
    a = i * tau / 5
    end = (x + 0.284 * cos(a), 0.07, z + 0.284 * sin(a))
    tube(trim, (x, 0.132, z), end, 0.033, 0.018)
    column(black, end[0], 0.012, end[2], 0.033, 0.055)
box(hide, x + 0.045, 0.413, z, 0.49, 0.12, 0.532, 0.047)

# Thin, curved lumbar shell with a woven insert and perimeter bead.
mesh_felt = material("Graphite weave", "32404a", 0.88, fabric=0.63)


# A flexible mesh sling tensioned between rounded rails.
def sling(u, v):
    width = 0.253 + 0.022 * cos(5 * v) - 0.049 * abs(2 * v - 1) ** 12
    return Vector(
        (
            x - 0.175 + 0.048 * u * u - 0.085 * v + 0.034 * sin(5.6 * v),
            0.49 + 0.648 * v,
            z + u * width,
        )
    )


for row in range(32):
    v = row / 32
    w = (row + 1) / 32
    for j in range(16):
        a = j / 8 - 1
        b = a + 0.125
        mesh(
            mesh_felt,
            [sling(a, v), sling(a, w), sling(b, w), sling(b, v)],
            [(0, 1, 2, 3)],
        )
    for side in (-1, 1):
        tube(trim, sling(side, v), sling(side, w), 0.015, n=12)
        tube(bronze, sling(side * 0.95, v), sling(side * 0.95, w), 0.002, n=6)
for v in (0, 1):
    for i in range(24):
        tube(trim, sling(i / 12 - 1, v), sling((i + 1) / 12 - 1, v), 0.017, n=12)
box(trim, x - 0.294, 0.77, z, 0.054, 0.585, 0.083, 0.022, tilt=0.15)
for side in (-1, 1):
    tube(trim, (x - 0.267, 0.646, z), sling(side, 0.326) - Vector((0.038, 0, 0)), 0.018)
    box(trim, x - 0.311, 1.117, z + side * 0.107, 0.039, 0.182, 0.04, 0.01)
box(trim, x - 0.273, 1.219, z, 0.085, 0.147, 0.424, 0.04, tilt=0.07)
box(hide, x - 0.242, 1.222, z, 0.078, 0.136, 0.408, 0.037, tilt=0.07)
for sign in (-1, 1):
    box(bronze, x + 0.055, 0.562, z + sign * 0.272, 0.047, 0.238, 0.028, 0.009)
    box(hide, x + 0.1, 0.674, z + sign * 0.285, 0.348, 0.054, 0.09, 0.021)
    box(bronze, x + 0.1, 0.646, z + sign * 0.285, 0.316, 0.006, 0.081, 0.002)
builder.parent = None
anchor("DeskFocus")
anchor("Window")

# Height-adjustable sit/stand base. Keep the writing surface in the reference plane.
for side in (-1, 1):
    d = z + side * 0.891
    box(plaster, 0.663, 0.039, d, 0.765, 0.055, 0.09, 0.021)
    box(plaster, 0.662, 0.274, d, 0.14, 0.427, 0.099, 0.014)
    box(silver, 0.662, 0.57, d, 0.117, 0.286, 0.081, 0.011)
    box(plaster, 0.662, 0.706, d, 0.69, 0.042, 0.107, 0.014)
box(trim, 0.69, 0.688, z, 0.151, 0.078, 1.75, 0.014)
box(desk, 0.666, 0.746, z, 0.917, 0.044, 2.117, 0.018)
box(plaster, 0.666, 0.722, z, 0.881, 0.008, 2.09, 0.004)
box(hide, 0.47, 0.772, z, 0.37, 0.008, 0.72, 0.003)
box(hide, 0.493, 0.780, z, 0.207, 0.006, 0.309, 0.002, angle=0.04)
box(pages, 0.494, 0.7915, z, 0.204, 0.017, 0.303, 0.003, angle=0.04)
box(accent, 0.492, 0.803, z, 0.21, 0.006, 0.31, 0.002, angle=0.04)
tube(black, (0.412, 0.783, z + 0.228), (0.544, 0.783, z + 0.251), 0.007)
tube(bronze, (0.544, 0.783, z + 0.251), (0.568, 0.783, z + 0.255), 0.007, 0.001)
# Desk accessories. Keep all parts of the laptop in the same local frame.
thread = material("Stitch", "6192ae", 0.8)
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

# Glazed espresso cup with hollow rim, handle, crema and cork saucer.
cx, cz = 0.464, z - 0.511
column(oak, cx, 0.769, cz, 0.077, 0.009, n=56)

ceramic = material("Celadon", "257989", 0.19)
crema = material("Crema", "b36a31", 0.48)
# Revolve the bowl section back down the inside of the lip.
profile = [
    (0.033, 0.778),
    (0.033, 0.783),
    (0.039, 0.786),
    (0.047, 0.799),
    (0.052, 0.825),
    (0.053, 0.861),
    (0.052, 0.865),
    (0.049, 0.866),
    (0.047, 0.864),
    (0.046, 0.845),
]
for j, ((r, h), (r2, h2)) in enumerate(pairwise(profile)):
    for i in range(48):
        a = i * tau / 48
        b = (i + 1) * tau / 48
        mesh(
            ceramic if j < 6 else pages,
            [
                (cx + rad * cos(t), y, cz + rad * sin(t))
                for rad, y, t in [(r, h, a), (r2, h2, a), (r2, h2, b), (r, h, b)]
            ],
            [(0, 1, 2, 3)],
            smooth=True,
        )
column(crema, cx, 0.846, cz, 0.0465, 0.004, n=56)
column(stem, cx, 0.849, cz, 0.043, 0.0012, n=56)
for j in range(8):
    x0 = cx - 0.022 + j * 0.0058
    for sign in (-1, 1):
        tube(
            pages,
            (x0, 0.8506, cz),
            (x0 + 0.009, 0.8506, cz + sign * (0.026 - 0.002 * j)),
            0.0029,
            0.0005,
            n=9,
        )
tube(pages, (cx - 0.028, 0.851, cz), (cx + 0.032, 0.851, cz), 0.0018, 0.0006)


def arc(a):
    return cx, 0.823 + 0.029 * sin(a), cz - 0.05 - 0.039 * cos(a)


for i in range(24):
    tube(ceramic, arc(-1.8 + i * 0.15), arc(-1.8 + (i + 1) * 0.15), 0.007, n=10)
# Split leaf planting at the bright corner. Individual bent blades have rib veins.
x, z = -1.114, 5.56
column(plaster, x, 0.009, z, 0.177, 0.461, 0.221, 64)
column(stem, x, 0.466, z, 0.208, 0.006, n=48)
for i in range(48):
    a = i * tau / 48
    column(plaster, x + 0.176 * cos(a), 0.018, z + 0.176 * sin(a), 0.005, 0.045, n=6)
olive = empty("Olive", (x, 0.47, z))
builder.parent = olive
for i in range(26):
    a = i * 2.4
    direction = Vector((cos(a), 0, sin(a)))
    span = Vector((-sin(a), 0, cos(a)))
    p = Vector((x, 0.467, z)) + direction * 0.07
    length = 0.31 + random.random() * 0.31
    h = 0.16 + random.random() * 0.46
    start = p + direction * (0.06 + random.random() * 0.094) + Vector((0, h, 0))
    tube(leaves[0], p, start, 0.006, 0.003, n=7)
    mat = leaves[i % 4]
    old = None
    for j in range(13):
        t = j / 12
        center = (
            start
            + direction * (length * t * 0.56)
            + Vector((0, length * (1.14 * t - 0.7 * t * t * t), 0))
        )
        width = 0.001 + 0.083 * sin(t * math.pi) ** 0.7
        strip = [
            center + span * (k * width) + Vector((0, -abs(k) * width * 0.26, 0))
            for k in (-1, 0, 1)
        ]
        if old:
            mesh(
                mat,
                old + strip,
                [(0, 1, 4, 3), (1, 2, 5, 4)],
            )
            tube(leaves[2], old[1], center, 0.0014, 0.001, n=4)
        old = strip
builder.parent = None
uv_scales = {oak: 1, city: 1, hide: 4, carpet: 4, wall: 5, mesh_felt: 8}
builder.finish_geometry(uv_scales, backdrop=city, world_pivots=(olive,))
contact_surface = builder.bake_contacts((city, light), uv_scales)
contact_surface(carpet, 0.59, 0.0106, 4.34, 3.8, 2.67, 68, 50, 0.54)
contact_surface(desk, 0.666, 0.7685, 4.483, 0.886, 2.084, 39, 91, 0.15)
contact_surface(hide, 0.47, 0.7765, 4.483, 0.363, 0.71, 24, 57, 0.065)

contact_surface(oak, -1.60, 0.7045, 2.89, 0.492, 2.14, 18, 72, 0.15)


def preview():
    lamp("Courtyard", (1.6, 2.61, 5.78), (-0.6, 0.65, 4.26), 295, 1.6, (1, 0.93, 0.81))
    lamp("Sky", (-1.7, 2, 5.4), (0.2, 0.6, 4.2), 90, 1.3, (0.76, 0.89, 1))
    lamp("Bounce", (2.4, 2.42, 3.1), (-0.32, 1.15, 4.48), 145, 2, (0.84, 0.9, 1))
    lamp("Entry", (0.83, 2.65, 2), (0.1, 1, 0.86), 72, 1.4, (1, 0.89, 0.71))
