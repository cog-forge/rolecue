import type { VRM } from "@pixiv/three-vrm";
import { Vector3 } from "three";

// Sample the resting rig once, so nods and gestures never move the camera.
// Hats and hair make total height an unreliable estimate of eye level.
export function restingEyeY(humanoid: VRM["humanoid"]) {
  const left = humanoid.getNormalizedBoneNode("leftEye");
  const right = humanoid.getNormalizedBoneNode("rightEye");
  if (!left || !right) return undefined;
  const position = new Vector3();
  return (
    (left.getWorldPosition(position).y + right.getWorldPosition(position).y) / 2
  );
}

/** Static upper-body framing. No animation or seated-skeleton contract is assumed. */
export function interviewFraming(
  height: number,
  floor: number,
  roomWidth: number,
  viewportHeight: number,
  close: boolean,
  eyeLevel?: number,
) {
  // Match the room's desktop grid breakpoint. The stage itself can be narrower than the room.
  const mobile = roomWidth < 1024;
  const defaultEyeY = floor + height * (mobile ? 0.86 : 0.84);
  const eyeY =
    eyeLevel !== undefined &&
    eyeLevel > floor + height * 0.75 &&
    eyeLevel < floor + height
      ? eyeLevel
      : defaultEyeY;
  return {
    targetY: floor + height * (mobile ? 0.84 : 0.78),
    eyeY,
    distance: height * (mobile ? (close ? 1.35 : 1.65) : close ? 1.02 : 1.16),
    offsetY: mobile ? viewportHeight * 0.17 : 0,
  };
}
