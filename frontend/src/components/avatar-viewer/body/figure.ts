import type { VRM } from "@pixiv/three-vrm";
import { Quaternion, Vector3, type Object3D } from "three";

const UP = new Vector3(0, 1, 0);

/**
 * Puts a VRM into the room and gives the rest of the body a space of its own: the origin is the seat,
 * +z is ahead, +x is the left hand. Rooms seat the interviewer facing +X.
 */
export function createFigure(vrm: VRM, yaw: number) {
  // VRM 0 files look the other way, and turn around the other way.
  const old = vrm.meta.metaVersion === "0";
  const flip = old ? -1 : 1;
  const front = new Quaternion().setFromAxisAngle(UP, yaw);
  const back = front.clone().invert();
  const rest = new Quaternion().setFromAxisAngle(UP, old ? Math.PI : 0);
  const origin = new Vector3();
  vrm.scene.quaternion.copy(front).multiply(rest);

  const toFigure = (point: Vector3) => point.sub(origin).applyQuaternion(back);
  return {
    flip,
    origin,
    front,
    toFigure,
    toWorld: (point: Vector3) => point.applyQuaternion(front).add(origin),
    at: (node: Object3D) => toFigure(node.getWorldPosition(new Vector3())),
    /** Sets the turn of a bone. Its parent has to be up to date. */
    face(node: Object3D, turn: Quaternion) {
      node.quaternion
        .copy(node.parent!.getWorldQuaternion(new Quaternion()).invert())
        .multiply(front)
        .multiply(turn)
        .multiply(rest);
      node.updateWorldMatrix(false, false);
    },
  };
}
export type Figure = ReturnType<typeof createFigure>;
