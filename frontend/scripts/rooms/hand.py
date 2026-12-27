"""The left hand of the Candidate, at rest on the desk. The shape key "Grip" closes it around a handle.

Needs Blender as a module, like build.py: python hand.py
"""
from pathlib import Path
from math import cos, exp, sin, tau

import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
output = Path(__file__).resolve().parents[2] / "public/intro/hand.glb"


def oval(center, radii, angle=0):
    # Sculpt in millimetres. Convert the glTF axes to Blender's Z-up frame.
    x, y, z = center
    a, b, c = radii
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, location=(x, -z, y))
    obj = bpy.context.object
    obj.scale = (a, c, b)
    obj.rotation_euler.z = angle
    return obj


def merge(parts, name, color):
    bpy.ops.object.select_all(action="DESELECT")
    for ob in parts:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    obj = bpy.context.object
    obj.name = name
    mat = bpy.data.materials.new(name)
    shader = mat.node_tree.nodes.get("Principled BSDF").inputs
    shader["Base Color"].default_value = (*color, 1)
    shader["Roughness"].default_value = 0.58
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    obj.scale = (0.001,) * 3
    return obj



def loft(rows):
    # Continuous cross sections avoid beads at the joints after remeshing.
    verts, faces = [], []
    count = 20
    for row, (x, y, z, height, width) in enumerate(rows):
        for i in range(count):
            theta = tau * i / count
            verts.append((x, -z - width * sin(theta), y + height * cos(theta)))
            if row:
                k = row * count + i
                j = row * count + (i + 1) % count
                faces.append((k - count, k, j, j - count))
    faces.extend([tuple(range(count)), tuple(reversed(range(len(verts)-count,len(verts))))])
    data = bpy.data.meshes.new("Profile")
    data.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new("Profile", data)
    bpy.context.scene.collection.objects.link(obj)
    return obj


skin = [
    loft([(88,-6,0,22,34),(58,-7,0,19,31),(35,-8,0,18,30),
          (16,-10,0,18,36),(-9,-11,1,18,41),(-29,-12,2,16,42),
          (-42,-14,0,13,37),(-49,-16,-4,8,28)]),
    oval((8,-16,-22),(37,15,20),-0.38),
    loft([(22,-14,-21,15,19),(3,-16,-34,15,17),(-16,-18,-47,13,14),
          (-30,-19,-54,12,12),(-43,-21,-59,10,10),(-57,-21,-63,10,10),
          (-64,-21,-64,8,8),(-68,-21,-64,3,4)]),
]
nails = [oval((-57,-12,-64),(7,1.5,5),-0.18)]
creases = []
for i, (length, radius) in enumerate([(79,9.2),(87,9.5),(81,8.9),(64,7.7)]):
    lateral = (i - 1.5) * 19.6
    spread = (i - 1.25) * 0.093
    base = [-34,-38,-34,-26][i]

    def at(u, height):
        return Vector((base-u*length,height,lateral+spread*length*u))

    rows=[]
    for t, y, r in [
        (-0.14,-13,1.22),(0,-12,1.21),(0.18,-14,1.03),
        (0.38,-15,0.91),(0.46,-15,1.0),(0.51,-16,0.96),
        (0.65,-19,0.82),(0.73,-21,0.87),(0.8,-22,0.80),
        (0.91,-23,0.81),(0.97,-23,0.67),(1,-23,0.37)]:
        rows.append((*at(t,y),radius*r,radius*r))
    skin.append(loft(rows))
    skin.append(oval(at(0,-9),(14,11-i*0.6,radius+1)))
    nails.append(oval(at(0.895,-23+radius*0.73),(length*0.081,1.25,radius*0.61),spread))
    creases.append((base,length,lateral,spread))

palm = merge(skin, "Hand", (0.52,0.252,0.16))
palm.data.remesh_voxel_size = 1.05
bpy.ops.object.voxel_remesh()
smooth = palm.modifiers.new("Blend joints", "SMOOTH")
smooth.factor = 0.82
smooth.iterations = 10
bpy.ops.object.modifier_apply(modifier=smooth.name)
for vertex in palm.data.vertices:
    x, z, y = vertex.co
    if y < -18:
        continue
    for base, length, lateral, spread in creases:
        u = (base-x)/length
        side = -z-lateral-spread*length*u
        if abs(side)>12:
            continue
        if -0.95 < u < 0:
            tendon = (side+0.01*lateral*(x-base))/3.2
            vertex.co.z += 1.12*exp(-tendon*tendon)*sin(-tau*u/1.9)
        if u>0:
            vertex.co.z -= sum(0.58*exp(-((u-j)*length/1.2)**2-(side/6)**2)
                              for j in (0.43,0.48,0.72))
with bpy.context.temp_override(object=palm, active_object=palm):
    simplify = palm.modifiers.new("Simplify", "DECIMATE")
    simplify.ratio = 0.2
    bpy.ops.object.modifier_apply(modifier=simplify.name)
    bpy.ops.object.shade_smooth()
nail = merge(nails, "Nails", (0.65, 0.34, 0.27))


def closed(x, y, z):
    """Where a point of the open hand goes when the fingers bend around a bar."""
    best = min(creases, key=lambda f: abs(z - f[2] - f[3] * (f[0] - x)))
    base, length, lateral, spread = best
    s = base - x
    side = z - lateral - spread * s
    reach = max(0, min(1, (17 - abs(side)) / 4))
    if s < -10 or reach == 0:
        return x, y, z
    # Walk along the bent finger in small steps, then put the point back at its height above the bone.
    slope = 0.1
    px, py, angle, at = base + 10, -12, 0.0, -10.0
    while at < s:
        step = min(1.0, s - at)
        angle = slope
        for joint, turn in ((-2, 1.02), (0.45 * length, 1.32), (0.75 * length, 0.72)):
            u = max(0, min(1, (at - joint + 7) / 14))
            angle += turn * u * u * (3 - 2 * u)
        px -= cos(angle) * step
        py -= sin(angle) * step
        at += step
    above = y - (-12 - slope * max(0, s))
    nx, ny = px - sin(angle) * above, py + cos(angle) * above
    # The fingers close up against each other.
    nz = z - spread * max(0, s) * 0.9
    return x + (nx - x) * reach, y + (ny - y) * reach, z + (nz - z) * reach


for obj in (palm, nail):
    obj.shape_key_add(name="Open")
    key = obj.shape_key_add(name="Grip")
    for point in key.data:
        x, back, y = point.co
        nx, ny, nz = closed(x, y, -back)
        point.co = (nx, -nz, ny)


def sleeve(rows, name, color, rough):
    count = 40
    verts, faces = [], []
    for row, (x, y, z, height, width, fold) in enumerate(rows):
        for i in range(count):
            a = tau * i / count
            wave = 1 + fold * sin(3 * a + row * 1.7) + fold * 0.6 * sin(5 * a - row)
            verts.append((x, -z - width * wave * sin(a), y + height * wave * cos(a)))
            if row:
                k, j = row * count + i, row * count + (i + 1) % count
                faces.append((k - count, k, j, j - count))
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    mat = bpy.data.materials.new(name)
    shader = mat.node_tree.nodes.get("Principled BSDF").inputs
    shader["Base Color"].default_value = (*color, 1)
    shader["Roughness"].default_value = rough
    obj.data.materials.append(mat)
    for poly in data.polygons:
        poly.use_smooth = True
    obj.scale = (0.001,) * 3


# A shirt cuff that shows a little, and the arm of a dark blue jacket.
sleeve(
    [(62, -7, 0, 24, 36, 0), (61, -7, 0, 25.5, 37.5, 0), (64, -7, 0, 26.5, 38.5, 0),
     (84, -6, 0, 27, 39, 0), (110, -5, 0, 27, 39, 0)],
    "Cuff", (0.86, 0.87, 0.88), 0.8,
)
sleeve(
    [(82, -6, 0, 28, 40.5, 0), (79, -6, 0, 30, 42.5, 0), (80, -6, 0, 32, 44.5, 0),
     (90, -5, 0, 33, 45, 0.004), (120, -4, 0, 35, 46, 0.014), (160, -3, 1, 38, 48, 0.02),
     (205, -2, 2, 41, 50, 0.026), (250, -1, 3, 44, 52, 0.022), (300, 0, 4, 48, 55, 0.03),
     (350, 0, 5, 52, 58, 0.026), (400, 0, 6, 55, 60, 0.02)],
    "Sleeve", (0.022, 0.042, 0.092), 0.86,
)
bpy.ops.export_scene.gltf(
    filepath=str(output),
    export_apply=False,
    export_animations=False,
    export_morph=True,
    export_morph_normal=True,
)
