"""Builds one room: geometry, its light map and reflections. Stages everything before it replaces a
public file.

Needs Python 3.13 with Blender as a module: pip install bpy==5.3.1 pillow
"""

import json
import runpy
import sys
import tempfile
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pipeline import PUBLIC, ROOMS, WEB, metadata, read_glb, slug_of, validate


def build(slug, options):
    source = ROOMS / slug_of(slug)
    meta = metadata(json.loads((source / "room.json").read_text()))
    work = WEB / ".cache" / slug
    work.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.name = meta["title"]
    bpy.context.scene.unit_settings.system = "METRIC"
    import light

    room = runpy.run_path(str(source / "scene.py"))
    if "--look" in options:
        for name, view in room["VIEWS"].items():
            light.look(work / f"look-{name}.png", *view)
        return
    draft = "--publish" not in options
    target = work if draft else PUBLIC / slug
    target.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=work) as staging:
        folder = Path(staging)
        objects = light.join()
        light.say(f"{len(objects)} objects")
        light.pack(objects)
        peak = light.bake(objects, 1024 if draft else 2048, 16 if draft else 224, folder)
        light.hide_stand_in()
        light.reflections(room["PROBE"], folder, 32 if draft else 256)
        light.export(folder, peak)
        validate(read_glb(folder / "room.glb"))
        for file in folder.iterdir():
            file.replace(target / file.name)


if __name__ == "__main__":
    build(sys.argv[1], sys.argv[2:])
