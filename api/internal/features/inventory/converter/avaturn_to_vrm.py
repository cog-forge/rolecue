"""Avaturn T2 adapter; Blender and the VRM extension own import/export."""

import argparse
import json
from pathlib import Path
import re
import sys
import tomllib

import addon_utils
import bpy


ADDON = "bl_ext.user_default.vrm"
VERSION = "4.10.2"
PROFILE = json.loads(Path(__file__).with_name("avaturn_profile.json").read_text())
BONES = PROFILE["bones"]

VOWELS = {"aa": "viseme_aa", "ih": "viseme_I", "ou": "viseme_U",
          "ee": "viseme_E", "oh": "viseme_O"}


def human_bone(bones, name):
    """Profile keys are VRM 1.0 bone names (camelCase); the extension's properties are snake_case."""
    return getattr(bones, re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower())


def bind(expression, meshes, target, weight=1.0):
    count = 0
    for mesh in meshes:
        keys = mesh.data.shape_keys
        if not keys or target not in keys.key_blocks:
            continue
        item = expression.morph_target_binds.add()
        item.node.mesh_object_name = mesh.name
        item.index = target
        item.weight = weight
        count += 1
    return count


def surface_role(mesh_name):
    if mesh_name.startswith("avaturn_hair_"):
        return "hair"
    return {
        "Head_Mesh": "skin", "Body_Mesh": "skin", "Eye_Mesh": "eyes",
        "Teeth_Mesh": "teeth", "Tongue_Mesh": "tongue",
    }.get(mesh_name)


def finish_surfaces(path):
    """Tune the exported PBR factors without rebaking textures or touching sparse data."""
    from bl_ext.user_default.vrm.common.gltf import pack_glb, parse_glb

    document, binary = parse_glb(path.read_bytes())
    # Use mesh identity, not material order or names (Tongue can use Teeth.001).
    # A shared material with conflicting roles must retain the source settings.
    roles = {}
    for mesh in document["meshes"]:
        role = surface_role(mesh.get("name", ""))
        for primitive in mesh["primitives"]:
            if "material" in primitive:
                roles.setdefault(primitive["material"], set()).add(role)

    for index, uses in roles.items():
        if len(uses) != 1 or None in uses:
            continue
        role = next(iter(uses))
        material = document["materials"][index]
        # Avaturn also exports hair on alpha cards. Preserve their opacity and
        # double-sided settings. The renderer excludes them from the shadow map.
        if role != "hair" and material.get("alphaMode") == "BLEND":
            continue
        if "KHR_materials_unlit" in material.get("extensions", {}):
            continue
        settings = PROFILE["surfaces"][role]
        pbr = material.setdefault("pbrMetallicRoughness", {})
        pbr["metallicFactor"] = 0
        pbr["roughnessFactor"] = pbr.get("roughnessFactor", 1) * settings["roughness"]
        if "normalTexture" in material:
            normal = material["normalTexture"]
            normal["scale"] = normal.get("scale", 1) * settings["normal"]
        material.setdefault("extras", {})["roleCueSurface"] = "v1:" + role
    path.write_bytes(pack_glb(document, binary))


def convert(args):
    module = addon_utils.enable(ADDON, default_set=True)
    if module is None:
        raise RuntimeError("VRM extension is not installed")
    manifest = tomllib.loads(Path(module.__file__).with_name("blender_manifest.toml").read_text())
    if manifest["version"] != VERSION:
        raise RuntimeError(f"VRM extension {VERSION} required")
    if bpy.app.version[:2] != (5, 2):
        raise RuntimeError("Blender 5.2 required")

    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    if bpy.ops.import_scene.gltf(filepath=args.input) != {"FINISHED"}:
        raise RuntimeError("GLB import failed")
    armatures = [obj for obj in bpy.data.objects if obj.type == "ARMATURE"]
    if len(armatures) != 1:
        raise ValueError("one Avaturn humanoid skeleton required")
    armature = armatures[0]
    meshes = [obj for obj in bpy.data.objects if obj.type == "MESH"]
    extension = armature.data.vrm_addon_extension
    extension.spec_version = "1.0"
    vrm = extension.vrm1
    for target, source in BONES.items():
        if source not in armature.data.bones:
            raise ValueError(f"unsupported Avaturn bone: {source}")
        human_bone(vrm.humanoid.human_bones, target).node.bone_name = source

    metadata = json.loads(Path(args.metadata).read_text()) if args.metadata else {}
    meta = vrm.meta
    meta.vrm_name = metadata.get("name", "Avaturn T2 local verification")
    meta.version = "1.0"
    meta.authors.add().value = metadata.get("author", "Avaturn")
    meta.references.add().value = "https://avaturn.me/"
    # Usage policy is server-configured; the fallback is for local verification.
    meta.avatar_permission = "onlySeparatelyLicensedPerson"
    meta.commercial_usage = metadata.get("commercial_usage", "personalNonProfit")
    meta.credit_notation = "required"
    meta.allow_redistribution = False
    meta.modification = "allowModification"
    meta.other_license_url = metadata.get("license_url", "")

    # The add-on can infer presets on import. Replace those binds rather than
    # stacking a second copy. Optional facial channels vary by Avaturn export.
    expressions = vrm.expressions
    for name, weights in PROFILE["presets"].items():
        preset = getattr(expressions.preset, name)
        preset.morph_target_binds.clear()
        for source, weight in weights.items():
            bind(preset, meshes, source, weight)
    for target, source in VOWELS.items():
        preset = getattr(expressions.preset, target)
        preset.morph_target_binds.clear()
        if not bind(preset, meshes, source):
            raise ValueError(f"missing lip-sync morph: {source}")

    # As in AvatarDirector, one full expression weight at 30 degrees.
    look = vrm.look_at
    look.type = "expression"
    for axis in (look.range_map_horizontal_inner, look.range_map_horizontal_outer,
                 look.range_map_vertical_down, look.range_map_vertical_up):
        axis.input_max_value = 30.0
        axis.output_scale = 1.0

    # Preserve every source facial channel, including the full phoneme set.
    targets = sorted({key.name for mesh in meshes if mesh.data.shape_keys
                      for key in list(mesh.data.shape_keys.key_blocks)[1:]})
    for target in targets:
        custom = expressions.custom.add()
        custom.custom_name = target
        bind(custom, meshes, target)

    result = bpy.ops.export_scene.vrm(
        filepath=args.output, armature_object_name=armature.name,
        use_addon_preferences=False, export_invisibles=False,
        export_only_selections=False, export_gltf_animations=False,
        export_all_influences=True, enable_advanced_preferences=True,
        export_try_sparse_sk=not args.dense_morphs, ignore_warning=False,
    )
    if result != {"FINISHED"} or not Path(args.output).is_file():
        raise RuntimeError("VRM export failed")
    finish_surfaces(Path(args.output))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--metadata")
    parser.add_argument("--dense-morphs", action="store_true",
                        help="Export dense shape keys for A/B verification")
    convert(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]))
