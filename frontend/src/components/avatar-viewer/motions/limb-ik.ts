import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import type { VRM } from "@pixiv/three-vrm";

export const position = (node: Object3D) =>
  node.getWorldPosition(new Vector3());

function rotateTo(node: Object3D, child: Object3D, point: Vector3) {
  const origin = position(node);
  const delta = new Quaternion().setFromUnitVectors(
    position(child).sub(origin).normalize(),
    point.clone().sub(origin).normalize(),
  );
  const parent = node.parent!.getWorldQuaternion(new Quaternion());
  node.quaternion
    .premultiply(parent.clone().invert().multiply(delta).multiply(parent))
    .normalize();
}

// Solve in world space, keeping the original bend plane and end-effector orientation.
// Each solve starts with the authored pose, so there is no accumulated IK drift.
export function reach(
  upper: Object3D,
  lower: Object3D,
  end: Object3D,
  target: Vector3,
  pole?: Vector3,
) {
  const a = position(upper),
    b = position(lower),
    c = position(end);
  const l = a.distanceTo(b),
    r = b.distanceTo(c);
  const axis = target.clone().sub(a);
  if (Math.min(l, r, axis.length()) < 1e-5) return;
  const d = MathUtils.clamp(
    axis.length(),
    Math.abs(l - r) + 1e-6,
    l + r - 1e-6,
  );
  axis.normalize();
  const bend = pole?.clone() ?? b.sub(a);
  bend.addScaledVector(axis, -bend.dot(axis));
  if (bend.lengthSq() < 1e-10) {
    bend.set(0, 0, 1).addScaledVector(axis, -axis.z);
    if (bend.lengthSq() < 1e-10) bend.set(1, 0, 0);
  }
  const along = (d * d + l * l - r * r) / (2 * d);
  const joint = a
    .clone()
    .addScaledVector(axis, along)
    .addScaledVector(
      bend.normalize(),
      Math.sqrt(Math.max(0, l * l - along * along)),
    );
  const orientation = end.getWorldQuaternion(new Quaternion());
  rotateTo(upper, lower, joint);
  rotateTo(lower, end, a.addScaledVector(axis, d));
  end.quaternion.copy(
    end
      .parent!.getWorldQuaternion(new Quaternion())
      .invert()
      .multiply(orientation),
  );
}

export function rightArm(vrm: VRM) {
  const bone = vrm.humanoid;
  const upper = bone.getNormalizedBoneNode("rightUpperArm"),
    lower = bone.getNormalizedBoneNode("rightLowerArm"),
    hand = bone.getNormalizedBoneNode("rightHand");
  if (!upper || !lower || !hand) return;
  const knuckle = bone.getNormalizedBoneNode("rightIndexProximal") ?? hand;
  const saved = [upper, lower, hand].map((node) => ({
    node,
    q: node.quaternion.clone(),
  }));
  let applied = false;
  return {
    contact: () => position(knuckle),
    solve(target: Vector3, weight: number) {
      if (weight <= 0) return;
      for (const { node, q } of saved) q.copy(node.quaternion);
      applied = true;
      const offset = target
        .clone()
        .sub(position(knuckle))
        .multiplyScalar(weight);
      reach(upper, lower, hand, position(hand).add(offset));
    },
    restore() {
      if (applied) for (const { node, q } of saved) node.quaternion.copy(q);
      applied = false;
    },
  };
}
