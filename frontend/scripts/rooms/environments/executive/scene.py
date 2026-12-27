import math
import random
from math import cos, sin, tau

import bpy
import builder
from builder import (
    SEAT,
    anchor,
    box,
    column,
    cushion,
    empty,
    lamp,
    material,
    mesh,
    panorama,
    picture,
    tube,
)
from mathutils import Vector

random.seed(428)
walnut = material("Honey oak", "cf9f73", 0.46, wood=True)
desk = material("Desk oak", "e0b283", 0.4, wood=True)
oak = material("Parquet", "f0dcc2", 0.5, wood=True)
bronze = material("Satin bronze", "d9b277", 0.3, 0.95)
trim = material("Gunmetal", "57504c", 0.38, 0.5)
wall = material("Sage wool", "6f948a", 0.92, fabric=0.3)
plaster = material("Limewash", "f3ebde", 0.92, fabric=0.08)
carpet = material("Woven stone", "b9ad9c", 0.98, fabric=0.42)
hide = material("Cognac leather", "74462b", 0.46, leather=True)
black = material("Ink", "131620", 0.46)
pages = material("Paper", "f4eee2", 0.85)
silver = material("Titanium", "b9b8b6", 0.3, 0.75)
light = material("Warm strip", "ffd9a3", 0.4, 0, 3.2)
glass = material("Reeded glass", "e9efec", 0.2, 0)
city = material("Skyline", "000000", 1, 0, 1.3, sky="morning.webp")
leaves = [
    material("Foliage" + str(i), c, 0.68)
    for i, c in enumerate(["384b2f", "657835", "94a34a", "29391b"])
]
stem = material("Bark", "604330", 0.9)
painting = material("Painting", "ffffff", 0.8)
painting_nodes = painting.node_tree
image = painting_nodes.nodes.new("ShaderNodeTexImage")
image.image = bpy.data.images.load(str(builder.source / "painting.webp"))
painting_nodes.links.new(
    image.outputs[0], painting_nodes.nodes.get("Principled BSDF").inputs["Base Color"]
)
glass.node_tree.nodes.get("Principled BSDF").inputs["Alpha"].default_value = 0.42

# Envelope: the room, and the corridor that the Candidate comes from.
box(trim, 1.12, -0.055, 1.6, 6.02, 0.08, 8.6)
builder.weight = 0.6
for i in range(43):
    box(oak, 1.12, -0.01, -2.6 + i * 0.20, 6.02, 0.02, 0.198)
builder.weight = 1
box(carpet, 0.75, 0.005, 4.34, 4.1, 0.01, 2.9, 0.004)
builder.weight = 0.4
box(plaster, 1, 3.05, 1.7, 6.8, 0.1, 9.2)
box(plaster, 4.16, 1.5, 1.6, 0.08, 3, 8.7)
box(plaster, 1, 1.5, -2.72, 6.8, 3, 0.08)
builder.weight = 0.8
box(plaster, -1.94, 1.5, 1.28, 0.08, 3, 8)
builder.weight = 0.7
panorama(city, (0.6, 3.2), 17, 32, 176, 0.53)
box(trim, -1.866, 1.5, 5.286, 0.118, 3, 0.048)
box(trim, -1.866, 0.055, 5.58, 0.118, 0.11, 0.63)
box(bronze, -1.80, 1.5, 5.286, 0.016, 3, 0.012)
for x in [-1.86, 0.13, 2.12, 4.1]:
    box(trim, x, 1.5, 5.89, 0.045, 3, 0.11, 0.003)
    box(bronze, x, 1.5, 5.83, 0.012, 3, 0.01)
for h in [0.05, 2.93]:
    box(trim, 1, h, 5.9, 6.2, 0.1, 0.14)
# Recessed ceiling lights, warm and small.
for x, z in ((0.5, 2.2), (2.5, 2.2), (0.5, 4.48), (2.5, 4.48), (-0.05, -0.55), (1.6, -0.55)):
    column(light, x, 2.992, z, 0.045, 0.006, n=24)
    column(bronze, x, 2.996, z, 0.056, 0.006, n=24)
# Limewashed wall with a panel of wool behind the interviewer, between two walnut pilasters.
box(light, -1.86, 2.91, 3.35, 0.018, 0.018, 3.8)
box(walnut, -1.84, 2.98, 3.35, 0.2, 0.1, 5.05)
box(trim, -1.88, 1.5, 4.48, 0.044, 2.95, 1.77)
builder.weight = 1.5
for side in (-1, 1):
    box(wall, -1.845, 1.5, 4.48 + side * 0.284, 0.05, 2.82, 0.56, 0.016)
builder.weight = 0.9
for side in (-1, 1):
    box(bronze, -1.822, 1.5, 4.48 + side * 0.57, 0.014, 2.83, 0.009)
    box(light, -1.835, 1.5, 4.48 + side * 0.583, 0.008, 2.81, 0.006)
    for j in range(9):
        z = 4.48 + side * (0.608 + j * 0.032)
        box(walnut, -1.81, 1.5, z, 0.061, 2.89, 0.023, 0.004)
# A walnut rail and a pair of framed studies on the long wall towards the door.
builder.weight = 0.8
box(walnut, -1.885, 0.06, 1.75, 0.03, 0.12, 1.75, 0.004)
for z in (1.42, 2.08):
    box(bronze, -1.885, 1.6, z, 0.024, 0.72, 0.52, 0.004)
    box(pages, -1.879, 1.6, z, 0.02, 0.69, 0.49)
    for k in range(3):
        box(
            (wall, plaster, bronze)[(k + int(z)) % 3],
            -1.868,
            1.42 + 0.17 * k,
            z,
            0.004,
            0.13,
            0.30 - 0.05 * k,
            0.001,
        )

# The wall of the door. The Candidate starts in front of it, so its outside has the detail.
anchor("Spawn")
anchor("Seat")
anchor("ArmLeft")
anchor("ArmRight")
anchor("Candidate")
anchor("Focus")
builder.weight = 0.8
for x, w in [(-1.21, 1.43), (2.27, 3.71)]:
    box(plaster, x, 1.5, 0.81, w, 3, 0.102)
    for z in (0.75, 0.87):
        box(walnut, x, 0.06, z, w, 0.12, 0.02, 0.003)
box(plaster, -0.055, 2.62, 0.81, 0.888, 0.76, 0.102)
for x in [-0.519, 0.413]:
    box(walnut, x, 1.12, 0.81, 0.054, 2.24, 0.15, 0.004)
box(walnut, -0.053, 2.255, 0.81, 0.984, 0.05, 0.15, 0.004)
# Ribbed walnut beside the door, a wall light, and the painting of the owner.
for i in range(13):
    box(walnut, -0.62 - i * 0.05, 1.5, 0.738, 0.032, 2.76, 0.03, 0.004)
box(bronze, -0.92, 1.62, 0.7, 0.05, 0.34, 0.03, 0.008)
column(light, -0.92, 1.5, 0.668, 0.018, 0.24)
builder.weight = 1.6
picture(painting, (1.73, 1.2, 0.735), (-1.05, 0, 0), (0, 0.7, 0))
builder.weight = 0.8
for y in (1.193, 1.907):
    box(bronze, 1.205, y, 0.74, 1.078, 0.014, 0.036, 0.002)
for x in (0.673, 1.737):
    box(bronze, x, 1.55, 0.74, 0.014, 0.728, 0.036, 0.002)
# A slim bench below it.
cushion(hide, (1.25, 0.42, 0.5), (1.1, 0.09, 0.36))
for x in (0.8, 1.7):
    box(bronze, x, 0.19, 0.5, 0.02, 0.38, 0.3, 0.004)

builder.parent = anchor("Door")
door = builder.parent
lever = anchor("Lever", door)
anchor("Handle", lever)
builder.weight = 1.4
# Walnut leaf with a tall light of reeded glass: from outside the room already glows.
box(walnut, 0.075, 1.11, 0, 0.15, 2.22, 0.042, 0.003)
box(walnut, 0.634, 1.11, 0, 0.468, 2.22, 0.042, 0.003)
for y, h in ((0.15, 0.3), (2.12, 0.2)):
    box(walnut, 0.275, y, 0, 0.25, h, 0.042, 0.003)
box(glass, 0.275, 1.16, 0, 0.25, 1.72, 0.01)
for i in range(16):
    tube(glass, (0.158 + i * 0.0156, 0.3, 0.004), (0.158 + i * 0.0156, 2.02, 0.004), 0.007, n=6)
for x in (0.152, 0.398):
    box(bronze, x, 1.16, 0, 0.006, 1.72, 0.046, 0.001)
for y in (0.15, 1.05, 2.02):
    column(bronze, 0.004, y, 0.022, 0.011, 0.1, n=12)
for sign in (-1, 1):
    builder.parent = door
    box(bronze, 0.82, 0.945, sign * 0.026, 0.052, 0.15, 0.012, 0.005)
    tube(bronze, (0.82, 0.945, 0), (0.82, 0.945, sign * 0.062), 0.011)
    tube(bronze, (0.82, 0.945, sign * 0.031), (0.82, 0.945, sign * 0.038), 0.021, n=24)
    builder.parent = lever
    tube(bronze, (0.008, 0, sign * 0.062), (-0.125, 0, sign * 0.062), 0.0105, n=20)
    tube(bronze, (-0.125, 0, sign * 0.062), (-0.129, 0, sign * 0.062), 0.0105, 0.007, n=20)
builder.parent = None
builder.weight = 1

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
# The interviewer's chair: three rolled cushions of leather on a walnut shell.
anchor("Chair")
x, z = SEAT, 4.483
column(bronze, x, 0.09, z, 0.03, 0.29)
for i in range(5):
    a = i * tau / 5
    end = (x + 0.284 * cos(a), 0.07, z + 0.284 * sin(a))
    tube(bronze, (x, 0.115, z), end, 0.024, 0.014)
    column(black, end[0], 0.012, end[2], 0.026, 0.05)
builder.weight = 1.5
cushion(hide, (x + 0.02, 0.425, z), (0.52, 0.12, 0.54))
back = (x - 0.2, 0.48)
for y, h, d in ((0.62, 0.25, 0.54), (0.862, 0.245, 0.56), (1.1, 0.24, 0.54)):
    cushion(
        hide, (x - 0.235, y, z), (0.115, h, d), curve=0.035, tilt=0.12, around=back
    )
cushion(
    walnut, (x - 0.285, 0.86, z), (0.035, 0.78, 0.55), curve=0.035, tilt=0.12, around=back
)
cushion(hide, (x - 0.225, 1.318, z), (0.095, 0.15, 0.36), curve=0.03, tilt=0.12, around=back)
for sign in (-1, 1):
    edge = z + sign * 0.3
    tube(bronze, (x + 0.02, 0.4, edge), (x + 0.02, 0.665, edge), 0.011)
    tube(bronze, (x - 0.24, 0.66, edge), (x + 0.02, 0.665, edge), 0.011)
    cushion(hide, (x + 0.06, 0.68, edge), (0.31, 0.042, 0.062))
# The Candidate's chair, seen on the way in.
cx = 1.83
builder.weight = 0.9
cushion(hide, (cx, 0.43, z), (0.52, 0.11, 0.54))
cushion(hide, (cx + 0.25, 0.7, z), (0.1, 0.44, 0.54), curve=-0.05, tilt=-0.14, around=(cx + 0.22, 0.5))
for a in (-1, 1):
    for b in (-1, 1):
        tube(walnut, (cx + 0.2 * a, 0.39, z + 0.2 * b), (cx + 0.245 * a, 0, z + 0.24 * b), 0.017, 0.012)
    tube(walnut, (cx + 0.24, 0.62, z + 0.295 * a), (cx - 0.16, 0.6, z + 0.295 * a), 0.016)
    tube(walnut, (cx - 0.16, 0.6, z + 0.295 * a), (cx - 0.19, 0.4, z + 0.25 * a), 0.016, 0.014)
builder.weight = 1
anchor("DeskFocus")
anchor("Window")
# Desk, inlaid edge and personal effects.
for side in [-1, 1]:
    box(walnut, 0.706, 0.366, z + side * 0.88, 0.796, 0.705, 0.204, 0.015)
    box(bronze, 0.706, 0.034, z + side * 0.88, 0.758, 0.052, 0.186, 0.004)
for i in range(41):
    box(walnut, 1.03, 0.366, z - 0.76 + i * 0.038, 0.022, 0.66, 0.024, 0.004)
builder.weight = 1.6
box(desk, 0.666, 0.733, z, 0.917, 0.07, 2.117, 0.015)
box(bronze, 0.666, 0.724, z, 0.922, 0.006, 2.12, 0.002)
box(hide, 0.47, 0.772, z, 0.37, 0.008, 0.72, 0.003)
# An open notebook on the interviewer's right. The pen that writes in it moves, so the browser draws it.
page = z + 0.2
box(hide, 0.405, 0.7785, page, 0.225, 0.005, 0.315, 0.002)
for side in (-1, 1):
    box(pages, 0.405, 0.784, page + side * 0.076, 0.212, 0.008, 0.148, 0.003)
    for i in range(11 if side < 0 else 6):
        short = 0.016 * (i % 3)
        at = page + side * 0.074 - short / 2
        box(trim, 0.49 - i * 0.0165, 0.7883, at, 0.0012, 0.0003, 0.112 - short)
box(bronze, 0.405, 0.7885, page, 0.212, 0.0005, 0.003)
# Desk accessories. Keep all parts of the laptop in the same local frame.
thread = material("Stitch", "b1865d", 0.8)
for i in range(55):
    for edge in [0.296, 0.644]:
        box(thread, edge, 0.777, z - 0.342 + i * 0.0126, 0.0012, 0.0006, 0.007)
for i in range(27):
    for edge in [-0.349, 0.349]:
        box(thread, 0.307 + i * 0.0126, 0.777, z + edge, 0.007, 0.0006, 0.0012)
angle = 0.39


def laptop(mat, a, h, b, w, height, d, bevel=0, tilt=0):
    box(
        mat,
        0.451 + a * cos(angle) - b * sin(angle),
        h,
        z + 0.665 + a * sin(angle) + b * cos(angle),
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

builder.weight = 0.45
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
builder.parent = olive
for i in range(4):
    a = i * 2.4
    branch(
        Vector((x, 0.448, z)),
        Vector((cos(a) * 0.29, 1, sin(a) * 0.29)),
        0.394 + i * 0.035,
        0.017,
        3,
    )

builder.parent = None


uv_scales = {
    oak: 1,
    walnut: 1,
    desk: 1,
    city: 1,
    hide: 4,
    carpet: 4,
    wall: 7,
    plaster: 7,
}
builder.finish_geometry(uv_scales, world_pivots=(olive,))
builder.somebody()

# Late morning. The sun is high enough to reach the desk and the wall behind the interviewer.
builder.sky("cfe2f5", 1.0)
builder.sun((-0.6, -0.55, -0.62), 6.5, "ffe8c9")
lamp("Window", (1.1, 1.5, 5.8), (0.9, 0.9, 2.5), (5.9, 2.8), 210, "eaf3ff")
lamp("Corner", (-1.86, 1.5, 5.6), (0, 1, 4.2), (0.5, 2.8), 12, "eaf3ff")
for x, z in ((0.5, 2.2), (2.5, 2.2), (0.5, 4.48), (2.5, 4.48)):
    lamp("Spot", (x, 2.97, z), (x, 0, z), (0.12, 0.12), 14, "ffe6c8")
for x in (-0.05, 1.6):
    lamp("Corridor", (x, 2.97, -0.55), (x, 0, -0.3), (0.3, 0.3), 34, "ffe6c8")
for h in (0.99, 1.49, 1.96, 2.42):
    lamp("Shelf", (-1.44, h, 3.075), (-1.7, h - 0.4, 3.075), (0.03, 0.78), 1.6, "ffd9a3")

PROBE = (SEAT + 0.14, 1.25, 4.483)
VIEWS = {
    "candidate": ((1.79, 1.294, 4.483), (-0.088, 0.965, 4.483), 36),
    "outside": ((0.02, 1.6, -1.25), (0.0, 1.35, 0.81), 50),
    "inside": ((-0.05, 1.6, 0.95), (0.1, 1.15, 4.4), 50),
    "aside": ((1.7, 1.55, 2.5), (-0.1, 1.05, 4.48), 42),
}
