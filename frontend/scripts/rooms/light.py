"""The light of a room, calculated with Cycles and stored in one light map.

Every surface that never moves gets a second set of UVs. The browser then draws window light,
bounces and soft shadows at the price of one texture, and only the interviewer is lit live.
"""

import json
import math
import time
from pathlib import Path

import bpy
import numpy as np
from builder import APART, WEIGHT, scene, xyz
from mathutils import Matrix
from PIL import Image

START = time.time()


def say(message):
    print(f"[{time.time() - START:5.1f}s] {message}", flush=True)


def cycles(samples):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 6
    scene.cycles.transparent_max_bounces = 12
    scene.cycles.caustics_reflective = scene.cycles.caustics_refractive = False
    scene.cycles.sample_clamp_indirect = 4
    scene.view_settings.view_transform = "AgX"


def glowing(mat):
    """Lamps and glass have no light map: one shines itself, the other shows what is behind it."""
    shader = mat.node_tree.nodes.get("Principled BSDF").inputs
    return shader["Emission Strength"].default_value > 0.5 or shader["Alpha"].default_value < 1


def join():
    """One object for everything that stands still, one for each thing that moves."""
    groups = {}
    for ob in list(scene.objects):
        if ob.type != "MESH" or ob.name.startswith("Stand-in"):
            continue
        if ob.modifiers:
            with bpy.context.temp_override(object=ob, active_object=ob):
                bpy.ops.object.modifier_apply(modifier="Face normals")
        for layer in ob.data.uv_layers:
            layer.name = "UVMap"
            break
        else:
            ob.data.uv_layers.new(name="UVMap")
        apart = bool(ob.get(APART)) or glowing(ob.data.materials[0])
        groups.setdefault((ob.parent, apart), []).append(ob)
    lit = []
    for (owner, apart), objects in groups.items():
        if not apart:
            _light_uv(objects)
        active = next((ob for ob in objects if ob.data.has_custom_normals), objects[0])
        if len(objects) > 1:
            with bpy.context.temp_override(
                active_object=active, selected_editable_objects=objects
            ):
                bpy.ops.object.join()
        active.name = active.data.name = (owner.name if owner else "Room") + (
            " glow" if apart else " body"
        )
        if not apart:
            lit.append(active)
    return lit


def _select(objects):
    for ob in scene.objects:
        ob.select_set(ob in objects)
    bpy.context.view_layer.objects.active = objects[0]


def _light_uv(parts):
    for part in parts:
        layers = part.data.uv_layers
        layers.active = layers.new(name="Light")
    _select(parts)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(
        angle_limit=math.radians(60), island_margin=0, scale_to_bounds=False
    )
    bpy.ops.object.mode_set(mode="OBJECT")
    for part in parts:
        # As many texels for each square metre as its weight asks for.
        data = part.data
        layer = data.uv_layers["Light"].data
        corners = np.empty(len(layer) * 2, dtype=np.float32)
        layer.foreach_get("uv", corners)
        uv = corners.reshape(-1, 2)
        used = world = 0.0
        for face in data.polygons:
            p = uv[list(face.loop_indices)]
            x, y = p[:, 0], p[:, 1]
            used += abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1))) / 2
            world += face.area
        uv *= math.sqrt(world / max(used, 1e-12)) * part.get(WEIGHT, 1.0)
        layer.foreach_set("uv", uv.ravel())


def pack(objects):
    for ob in objects:
        ob.data.uv_layers.active = ob.data.uv_layers["Light"]
    _select(objects)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(
        rotate=True, margin_method="FRACTION", margin=0.001, shape_method="AABB"
    )
    bpy.ops.object.mode_set(mode="OBJECT")
    say("light map packed")


def bake(objects, size, samples, folder):
    """The light that arrives, without the colour of the things it falls on."""
    image = bpy.data.images.new("Light", size, size, float_buffer=True, alpha=False)
    image.colorspace_settings.name = "Linear Rec.709"
    trees = {slot.material.node_tree for ob in objects for slot in ob.material_slots}
    for tree in trees:
        node = tree.nodes.new("ShaderNodeTexImage")
        node.name, node.image = "Light target", image
        tree.nodes.active = node
    cycles(samples)
    settings = scene.render.bake
    settings.use_pass_direct = settings.use_pass_indirect = True
    settings.use_pass_color = False
    settings.margin = max(3, size // 512)
    _select(objects)
    bpy.ops.object.bake(type="DIFFUSE", use_clear=True)
    say(f"light map of {size} baked")
    for tree in trees:
        tree.nodes.remove(tree.nodes["Light target"])
    pixels = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    light = np.maximum(pixels.reshape(size, size, 4)[::-1, :, :3], 0)
    light = _denoise(_fill(light), folder)
    # Eight bits have to be enough: next to the window a few texels lose their excess.
    lit = light.max(axis=2)
    peak = float(np.quantile(lit[lit > 0], 0.985))
    level = np.clip(light / peak, 0, 1)
    # The curve of sRGB, which the browser undoes for free.
    coded = np.where(
        level <= 0.0031308, level * 12.92, 1.055 * level ** (1 / 2.4) - 0.055
    )
    noise = np.random.default_rng(76).uniform(-0.5, 0.5, coded.shape)
    picture = Image.fromarray(
        np.clip(coded * 255 + noise, 0, 255).round().astype(np.uint8)
    )
    picture.save(folder / "light.webp", quality=90, method=6)
    say(f"light map written, brightest {peak:.3f}")
    return peak


def _fill(light):
    """Spreads the light of each island into the space around it, so no edge turns dark."""
    known = (light.max(axis=2) > 0).astype(np.float32)
    levels = [(light * known[..., None], known)]
    while levels[-1][1].shape[0] > 1:
        c, k = levels[-1]
        n = k.shape[0] // 2
        levels.append(
            (
                c.reshape(n, 2, n, 2, 3).sum(axis=(1, 3)),
                k.reshape(n, 2, n, 2).sum(axis=(1, 3)),
            )
        )
    c, k = levels.pop()
    filled = c / np.maximum(k, 1e-6)[..., None]
    for c, k in reversed(levels):
        coarse = filled.repeat(2, axis=0).repeat(2, axis=1)
        own = np.minimum(k, 1)[..., None]
        filled = coarse * (1 - own) + c / np.maximum(k, 1e-6)[..., None] * own
    return filled


def _denoise(light, folder):
    """Intel's denoiser, which comes with Blender as a node of the compositor."""
    size = light.shape[0]
    noisy = bpy.data.images.new("Noisy", size, size, float_buffer=True, alpha=False)
    noisy.colorspace_settings.name = "Linear Rec.709"
    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[..., :3] = light
    noisy.pixels.foreach_set(rgba[::-1].ravel())
    noisy.update()
    work = bpy.data.scenes.new("Denoise")
    work.render.resolution_x = work.render.resolution_y = size
    tree = bpy.data.node_groups.new("Denoise", "CompositorNodeTree")
    tree.interface.new_socket(
        "Image", in_out="OUTPUT", socket_type="NodeSocketColor"
    )
    source = tree.nodes.new("CompositorNodeImage")
    denoise = tree.nodes.new("CompositorNodeDenoise")
    result = tree.nodes.new("NodeGroupOutput")
    source.image = noisy
    tree.links.new(source.outputs[0], denoise.inputs[0])
    tree.links.new(denoise.outputs[0], result.inputs[0])
    work.compositing_node_group = tree
    work.render.use_compositing = True
    work.render.compositor_device = "CPU"  # Works without a screen.
    work.render.image_settings.file_format = "OPEN_EXR"
    work.render.image_settings.color_depth = "32"
    path = folder / "clean.exr"
    work.render.filepath = str(path)
    bpy.ops.render.render(write_still=True, scene=work.name)
    clean = bpy.data.images.load(str(path))
    clean.colorspace_settings.name = "Linear Rec.709"
    pixels = np.empty(size * size * 4, dtype=np.float32)
    clean.pixels.foreach_get(pixels)
    path.unlink()
    bpy.data.scenes.remove(work)
    return np.maximum(pixels.reshape(size, size, 4)[::-1, :, :3], 0)


def hide_stand_in():
    for ob in bpy.data.objects:
        if ob.name.startswith("Stand-in"):
            ob.hide_render = True


def reflections(p, folder, samples):
    """What the interviewer's face sees: it lights the skin and shines in the eyes."""
    data = bpy.data.cameras.new("Probe")
    data.type = "PANO"
    data.panorama_type = "EQUIRECTANGULAR"
    probe = bpy.data.objects.new("Probe", data)
    scene.collection.objects.link(probe)
    # The middle of the picture is where three.js expects it: towards -x of the browser.
    probe.matrix_world = (
        Matrix.Translation(xyz(p))
        @ Matrix.Rotation(math.pi / 2, 4, "Z")
        @ Matrix.Rotation(math.pi / 2, 4, "X")
    )
    scene.camera = probe
    cycles(samples)
    scene.render.resolution_x, scene.render.resolution_y = 512, 256
    scene.render.image_settings.file_format = "HDR"
    scene.render.filepath = str(folder / "lighting.hdr")
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(probe)
    say("reflections")


def look(path, position, target, fov, size=(960, 540), samples=24):
    """A quick picture with Cycles, to judge a design before the light is baked."""
    data = bpy.data.cameras.new("Look")
    data.sensor_fit = "VERTICAL"
    data.angle_y = math.radians(fov)
    data.clip_start = 0.02
    camera = bpy.data.objects.new("Look", data)
    scene.collection.objects.link(camera)
    camera.location = xyz(position)
    camera.rotation_euler = (
        (xyz(target) - camera.location).to_track_quat("-Z", "Y").to_euler()
    )
    scene.camera = camera
    cycles(samples)
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(camera)
    say(Path(path).name)


def export(folder, peak):
    for ob in list(bpy.data.objects):
        if ob.type in {"LIGHT", "CAMERA"} or ob.name.startswith("Stand-in"):
            bpy.data.objects.remove(ob)
            continue
        for key in (APART, WEIGHT):
            if key in ob:
                del ob[key]
    facts = bpy.data.objects.new("Light", None)
    scene.collection.objects.link(facts)
    facts["peak"] = round(peak, 4)
    for image in bpy.data.images:
        # Weaves and grain repeat every few centimetres: half the pixels are enough for bumps.
        if image.size[0] > 512 and ("nor" in image.name or "leather" in image.name):
            image.scale(512, 512)
    bpy.ops.export_scene.gltf(
        filepath=str(folder / "room.glb"),
        export_apply=True,
        export_animations=False,
        export_image_format="JPEG",
        export_jpeg_quality=86,
        export_extras=True,
        export_vertex_color="NONE",
    )
    say(json.dumps({"MB": round((folder / "room.glb").stat().st_size / 1e6, 2)}))
