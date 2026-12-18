"""Blender 5: bake the chair take's new timing to source frames at 20 Hz."""

import json
from pathlib import Path

import bpy


def bake():
    control = bpy.data.objects.new("Farewell timing", None)
    action = None
    try:
        # Gather weight over the feet before pushing up, then ease into standing.
        keys = [
            (0, 433),
            (8, 418),
            (16, 390),
            (22, 380),
            (32, 364),
            (40, 347),
            (49, 320),
        ]
        for frame, source in keys:
            control.location.x = source
            control.keyframe_insert(data_path="location", index=0, frame=frame)
        action = control.animation_data.action
        curve = action.layers[0].strips[0].channelbags[0].fcurves[0]
        for key in curve.keyframe_points:
            key.handle_left_type = key.handle_right_type = "AUTO_CLAMPED"
        curve.update()
        return [round(curve.evaluate(i), 3) for i in range(50)]
    finally:
        bpy.data.objects.remove(control)
        if action:
            bpy.data.actions.remove(action)


if __name__ == "__main__":
    frontend = Path(__file__).resolve().parents[2]
    target = frontend / "src/components/avatar-viewer/motions/rise.json"
    target.write_text(json.dumps(bake()) + "\n")
