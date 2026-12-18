import { MathUtils, type Camera, PerspectiveCamera, Vector3 } from "three";
import type { VRM } from "@pixiv/three-vrm";
import { position, reach } from "./limb-ik";
import rise from "./rise.json";

// Blender samples at 20 Hz reference the original 30 Hz chair take.
// The wave runs forwards, blending in once the right palm leaves the chair.
export function farewellPose(seconds: number) {
  const index = Math.min(seconds * 20, rise.length - 1);
  const i = Math.floor(index);
  const frame = MathUtils.lerp(rise[i], rise[i + 1] ?? rise[i], index - i);
  const wave = Math.min(316, 236 + Math.max(0, seconds - 2.05) * 30);
  return {
    chair: frame / 30,
    wave: wave / 30,
    blend: MathUtils.smoothstep(seconds, 2.05, 2.52),
  };
}

export function frameFarewell(
  model: VRM,
  camera: Camera,
  seconds: number,
  dt: number,
) {
  // Keep the free hand outside the folder as the weight leaves the chair.
  const rig = model.humanoid;
  const weight =
    MathUtils.smoothstep(seconds, 1.28, 1.58) *
    (1 - MathUtils.smoothstep(seconds, 2.04, 2.4));
  if (weight > 0) {
    const arm = rig.getNormalizedBoneNode("rightUpperArm")!;
    const elbow = rig.getNormalizedBoneNode("rightLowerArm")!;
    const hand = rig.getNormalizedBoneNode("rightHand")!;
    const wrist = position(hand);
    const shoulder = position(arm);
    wrist.z = MathUtils.lerp(
      wrist.z,
      Math.max(wrist.z, shoulder.z + 0.095),
      weight,
    );
    reach(arm, elbow, hand, wrist);
  }
  const head = model.humanoid.getNormalizedBoneNode("head")!;
  const target = position(head);
  target.y -= 0.135;
  // Portrait framing needs extra space for the waving hand.
  if (camera instanceof PerspectiveCamera) {
    const portrait = 1 - MathUtils.smoothstep(camera.aspect, 0.4, 0.85);
    target.z += 0.08 * portrait * MathUtils.smoothstep(seconds, 1.3, 2.2);
    const fov = 36 + 11 * portrait;
    camera.fov = MathUtils.damp(camera.fov, fov, 6, dt);
    camera.updateProjectionMatrix();
  }
  const direction = camera.getWorldDirection(new Vector3());
  const aim = target.sub(camera.position).normalize();
  camera.lookAt(
    direction.lerp(aim, 1 - Math.exp(-8 * dt)).add(camera.position),
  );
  const nod = Math.sin(Math.PI * MathUtils.smoothstep(seconds, 0.05, 0.8)) ** 2;
  head.rotateX(0.12 * nod);
  model.expressionManager?.setValue(
    "happy",
    0.32 * MathUtils.smoothstep(seconds, 0, 0.55),
  );
}
