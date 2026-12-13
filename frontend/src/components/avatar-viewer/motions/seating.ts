import type { VRM } from "@pixiv/three-vrm";
import { Euler, MathUtils, Quaternion, type Object3D } from "three";

// The chair take looks back over the shoulder. With a dossier in hand we
// instead glance down at the armrest, hinge forward, then raise the eyes.
// Blend in world space so pelvis twist doesn't accumulate along the neck.
export function seatPosture(model: VRM, frame: number) {
  const ease = (a: number, b: number) => MathUtils.smoothstep(frame, a, b);
  const blend = ease(306, 326) * (1 - ease(373, 397));
  if (!blend) return;
  const glance = ease(314, 341) * (1 - ease(341, 373));
  const bend = ease(338, 369) * (1 - ease(369, 397));
  function orient(
    node: Object3D | null,
    yaw: number,
    pitch: number,
    roll: number,
  ) {
    if (!node?.parent) return;
    const local = node.parent
      .getWorldQuaternion(new Quaternion())
      .invert()
      .multiply(
        new Quaternion().setFromEuler(
          new Euler(pitch, Math.PI / 2 + yaw, roll, "YXZ"),
        ),
      );
    node.quaternion.slerp(local, blend);
  }
  const rig = model.humanoid;
  orient(
    rig.getNormalizedBoneNode("spine"),
    0.13 * glance,
    0.32 * bend,
    -0.045 * glance,
  );
  orient(
    rig.getNormalizedBoneNode("chest"),
    0.15 * glance,
    0.39 * bend,
    -0.05 * glance,
  );
  orient(
    rig.getNormalizedBoneNode("neck"),
    0.18 * glance,
    0.15 * glance + 0.31 * bend,
    -0.04 * glance,
  );
  orient(
    rig.getNormalizedBoneNode("head"),
    0.25 * glance,
    0.12 + 0.24 * glance + 0.09 * bend,
    -0.04 * glance,
  );
}
