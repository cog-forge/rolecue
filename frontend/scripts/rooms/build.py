"""Blender entry point. Stage outputs before replacing any public GLB."""

import json
import runpy
import shutil
import sys
import tempfile
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pipeline import PUBLIC, ROOMS, WEB, metadata, read_glb, slug_of, validate


def build(slug, publish):
    if not bpy.app.background:
        raise RuntimeError("Use a separate background Blender process")
    source = ROOMS / slug_of(slug)
    meta = metadata(json.loads((source / "room.json").read_text()))
    work = WEB / ".cache" / slug
    work.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.name = meta["title"]
    bpy.context.scene.unit_settings.system = "METRIC"
    import builder

    scene = runpy.run_path(str(source / "scene.py"))
    builder.export(work)
    asset = work / "room.glb"
    validate(read_glb(asset))
    scene["preview"]()
    builder.save_preview(work / f"{slug}.blend")
    if publish:
        target = PUBLIC / slug
        target.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=target) as staging:
            shutil.copy(asset, staging)
            (Path(staging) / asset.name).replace(target / asset.name)


if __name__ == "__main__":
    slug, *options = sys.argv[sys.argv.index("--") + 1 :]
    build(slug, "--publish" in options)
