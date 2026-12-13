"""Resting hand for the optional first-person preview. Run with Blender -b -P."""
from pathlib import Path
from math import cos, sin, tau, exp

import bpy
from mathutils import Vector

if not bpy.app.background:
    raise RuntimeError("Use a separate Blender process")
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
palm.modifiers.new("Simplify","DECIMATE").ratio=0.2
bpy.ops.object.shade_smooth()
merge(nails, "Nails", (0.65,0.34,0.27))
bpy.ops.export_scene.gltf(filepath=str(output), export_apply=True, export_animations=False)
