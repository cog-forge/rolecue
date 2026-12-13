"""Offline Cycles reference for trusted, local RoleCue VRMs. Never run during upload."""

import argparse
import json
from pathlib import Path
from struct import unpack
import sys

import bpy
from mathutils import Vector


def aim(obj, target):
    obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()


def render(source, output):
    if not bpy.app.background or output.exists() or output.suffix.lower() != ".png":
        raise ValueError("Use a background session and a new PNG path")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source), import_pack_images=True)
    scene = bpy.context.scene
    # Read the exported morph bindings from the embedded glTF, leaving the rig intact.
    with source.open("rb") as stream:
        length = unpack("<I", stream.read(20)[12:16])[0]
        doc = json.loads(stream.read(length))
    preset = doc["extensions"]["VRMC_vrm"]["expressions"]["preset"]["happy"]
    for bind in preset.get("morphTargetBinds", []):
        node = doc["nodes"][bind["node"]]
        obj = scene.objects.get(node["name"])
        if not obj or not obj.data.shape_keys:
            raise ValueError(f"Missing expression mesh {node['name']}")
        obj.data.shape_keys.key_blocks[bind["index"] + 1].value = 0.45 * bind["weight"]

    for mat in bpy.data.materials:
        if not mat.node_tree:
            continue
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        if mat.name in ("Head", "Body"):
            bsdf.inputs["Subsurface Weight"].default_value = 0.18
            bsdf.inputs["Subsurface Scale"].default_value = 0.003
        elif mat.name == "Eyes":
            bsdf.inputs["Coat Weight"].default_value = 0.45
            bsdf.inputs["Coat Roughness"].default_value = 0.14
        elif mat.name.startswith("avaturn_hair_"):
            bsdf.inputs["Anisotropic"].default_value = 0.45

    eye = next(o for o in scene.objects if o.type == "MESH" and o.data.name == "Eye_Mesh")
    center = eye.matrix_world @ (sum((Vector(v) for v in eye.bound_box), Vector()) / 8)
    target = center - Vector((0, 0, 0.045))
    bpy.ops.object.camera_add(location=center + Vector((0, -1.1, 0)))
    scene.camera = bpy.context.object
    scene.camera.data.lens = 90
    aim(scene.camera, target)
    for offset, power, tint, size in [
        ((-1.1, -1.7, 0.9), 95, (1, 0.91, 0.83), 1.1),
        ((1.4, -0.8, 0.5), 33, (0.8, 0.89, 1), 1.5),
        ((0.8, 1, 0.8), 65, (0.78, 0.87, 1), 0.8),
    ]:
        bpy.ops.object.light_add(type="AREA", location=target + Vector(offset))
        light = bpy.context.object
        light.data.energy, light.data.color, light.data.size = power, tint, size
        aim(light, target)
    scene.world = bpy.data.worlds.new("Studio")
    scene.world.color = (0.35, 0.35, 0.35)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.render.resolution_x = scene.render.resolution_y = 512
    scene.render.resolution_percentage = 100
    scene.render.filepath = str(output)
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    render(args.source.resolve(), args.output.resolve())
