import { MathUtils, Quaternion, Vector2, Vector3, type Camera } from "three";
import type { useRoom } from "../rooms/interior";
import type { VRM } from "@pixiv/three-vrm";
import { position } from "../motions/limb-ik";

export type Room = ReturnType<typeof useRoom>;
const smooth = MathUtils.smoothstep;
export function attention(time: number) {
  // A brief saccade leads the slower neck rotation after the latch clicks.
  return 0.17 * smooth(time, 2.12, 2.36) + 0.83 * smooth(time, 2.23, 3.36);
}

export class SeatedCamera {
  pointer = new Vector2();
  private offset = new Vector2();
  private attentionPoint = new Vector3();
  private gaze = new Vector3();
  private target = new Vector3();
  private look = new Vector3();
  distance = 1;
  exposure = 1;
  update(
    camera: Camera,
    room: Room,
    face: Vector3,
    time: number,
    dt: number,
    snap: boolean,
    reduced: boolean,
  ) {
    const origin = room.candidate;
    const desk = room.desk ?? this.target.fromArray(room.pack.desk.target);
    const gaze = this.gaze;
    this.look.copy(room.hinge).addScaledVector(room.spindle, 0.7);
    this.look.y += 0.24;
    this.look.lerp(face, smooth(time, 3.2, 5.1));
    this.look.y -=
      0.24 * smooth(time, 3.2, 5.1) - 0.04 * smooth(time, 12, 15.4);
    // Interpolate directions rather than points at very different depths.
    const turn = attention(time);
    this.distance = MathUtils.lerp(
      origin.distanceTo(desk),
      origin.distanceTo(this.look),
      turn,
    );
    this.look.sub(origin).normalize();
    this.target
      .copy(desk)
      .sub(origin)
      .normalize()
      .lerp(this.look, turn)
      .normalize();
    if (reduced) this.target.copy(room.focus).sub(origin).normalize();
    // Two short settling stages filter gait bob without adding a long
    // delay when the interviewer changes direction. Seek resets both.
    const rate = MathUtils.lerp(36, 15, smooth(time, 3.2, 5.1));
    const damping = snap || reduced ? 1 : 1 - Math.exp(-dt * rate);
    this.attentionPoint.lerp(this.target, damping).normalize();
    gaze.lerp(this.attentionPoint, damping).normalize();
    this.offset.lerp(this.pointer, snap || reduced ? 1 : 1 - Math.exp(-dt * 6));
    camera.position.copy(origin);
    if (!reduced) camera.position.y += 0.0022 * Math.sin(time * 1.52);
    camera.lookAt(this.look.copy(camera.position).add(gaze));
    if (!reduced) {
      camera.rotateY(-this.offset.x * 0.34);
      camera.rotateX(-this.offset.y * 0.2);
    }
    const towardWindow = room.window
      ? camera
          .getWorldDirection(this.look)
          .dot(this.target.copy(room.window).sub(origin).normalize())
      : 0;
    const ev = 1 - 0.13 * smooth(towardWindow, 0.12, 0.85);
    this.exposure = MathUtils.lerp(
      this.exposure,
      ev,
      snap ? 1 : 1 - Math.exp(-dt * 3),
    );
    return reduced ? 1 : this.exposure * (0.06 + 0.94 * smooth(time, 0, 1.55));
  }
}

// The normalized VRM skeleton faces +Z. Preserve the authored wave and
// constrain the correction so that the neck never tracks behind the torso.
export function eyeContact(
  model: VRM,
  room: Room,
  time: number,
  writing: number,
) {
  const head = model.humanoid.getNormalizedBoneNode("head")!;
  const eyes = position(head);
  eyes.y += 0.065;
  const glance = smooth(time, 11.75, 12.55) * (1 - smooth(time, 12.55, 13.9));
  const weight = (1 - writing) * smooth(time, 8.4, 9.65) * (1 - glance);
  if (weight) {
    const desired = room.candidate.clone().sub(eyes).normalize();
    const world = head.getWorldQuaternion(new Quaternion());
    const front = new Vector3(0, 0, 1).applyQuaternion(world);
    const delta = new Quaternion().setFromUnitVectors(front, desired);
    const correction = new Quaternion()
      .rotateTowards(delta, 0.32)
      .slerp(new Quaternion(), 1 - weight);
    head.quaternion.copy(
      head
        .parent!.getWorldQuaternion(new Quaternion())
        .invert()
        .multiply(correction)
        .multiply(world),
    );
  }
  return eyes;
}
