import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";
import { MathUtils, Matrix4, type Object3D, Quaternion, Vector3 } from "three";
import type { HandPose } from "./gestures";
import type { Figure } from "./figure";

export type Side = "left" | "right";
const { degToRad } = MathUtils;
const UP = new Vector3(0, 1, 0);
/** A relaxed arm is never quite straight: how far of its length a hand goes. */
const EASY = 0.9;
const AHEAD = new Vector3(0, 0, 1);

/** The turn that takes one pair of directions to another. The second one only has to be close. */
function frame(along: Vector3, across: Vector3) {
  const x = along.clone().normalize();
  const y = across.clone().addScaledVector(x, -across.dot(x)).normalize();
  return new Matrix4().makeBasis(x, y, x.clone().cross(y));
}
const turnOf = ([a, b]: [Vector3, Vector3], [c, d]: [Vector3, Vector3]) =>
  new Quaternion().setFromRotationMatrix(
    frame(c, d).multiply(frame(a, b).transpose()),
  );

/**
 * One arm of somebody who looks along +z of their own space, so the left arm points to +x at rest. It
 * is solved from nothing in each frame: nothing can add up over a long interview.
 */
export function createArm(vrm: VRM, figure: Figure, side: Side) {
  const out = side === "left" ? 1 : -1;
  const bone = (name: string) =>
    vrm.humanoid.getNormalizedBoneNode(`${side}${name}` as VRMHumanBoneName);
  const [upper, lower, hand] = ["UpperArm", "LowerArm", "Hand"].map(bone);
  if (!upper || !lower || !hand) return null;
  const { at, face, flip } = figure;
  const upperLength = at(upper).distanceTo(at(lower));
  const lowerLength = at(lower).distanceTo(at(hand));

  // At rest the palm looks down, and the elbow bends forward around the vertical axis.
  const rest = new Vector3(out, 0, 0);
  const hinge = new Vector3(0, -out, 0);
  const palm = new Vector3(0, -1, 0);
  // Not every model rests in an exact T: some keep the forearm a little forward, and solving as if it
  // were straight puts the wrist on the other side of the body.
  const upperRest = at(lower).sub(at(upper)).normalize();
  const lowerRest = at(hand).sub(at(lower)).normalize();

  const fingers = (["Index", "Middle", "Ring", "Little"] as const).map(
    (name, index) => ({
      index,
      joints: ["Proximal", "Intermediate", "Distal"].map((joint) =>
        bone(name + joint),
      ),
    }),
  );
  const thumb = ["Metacarpal", "Proximal", "Distal"].map((joint) =>
    bone(`Thumb${joint}`),
  );
  const bend = (
    node: Object3D | null | undefined,
    x: number,
    y: number,
    z: number,
  ) => node?.rotation.set(degToRad(x) * flip, degToRad(y), degToRad(z) * flip);

  return {
    /** Compared with an arm of average length: the poses are written for that one. */
    reach: (upperLength + lowerLength) / 0.5,
    /** Where the index finger leaves the hand. */
    knuckle: () => at(fingers[0].joints[0] ?? hand),
    /** Puts the wrist at a place and turns the hand. */
    solve(
      wrist: Vector3,
      { turn, tilt, roll, curl, spread }: HandPose,
      fidget: (finger: number) => number = () => 0,
    ) {
      const shoulder = at(upper);
      const line = wrist.clone().sub(shoulder);
      // Somebody with short arms keeps the hands nearer instead of locking the elbows.
      const easy = (upperLength + lowerLength) * EASY;
      const beside = line.x ** 2 + line.y ** 2;
      if (line.z > 0 && line.length() > easy)
        line.z = Math.min(line.z, Math.sqrt(Math.max(0, easy ** 2 - beside)));
      const distance = MathUtils.clamp(
        line.length(),
        Math.abs(upperLength - lowerLength) + 0.01,
        (upperLength + lowerLength) * 0.995,
      );
      line.normalize();
      // An elbow hangs down and a little outwards, unless the hand is high.
      const pole = new Vector3(0.45 * out, -1, -0.4);
      pole.addScaledVector(line, -pole.dot(line)).normalize();
      const along =
        (distance ** 2 + upperLength ** 2 - lowerLength ** 2) / (2 * distance);
      const height = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
      const elbow = shoulder
        .clone()
        .addScaledVector(line, along)
        .addScaledVector(pole, height);
      const end = shoulder.clone().addScaledVector(line, distance);
      const first = elbow.clone().sub(shoulder).normalize();
      const second = end.sub(elbow).normalize();
      const axis = first.clone().cross(second).normalize();
      face(upper, turnOf([upperRest, hinge], [first, axis]));

      // Where the fingers point and the palm looks.
      const pointing = AHEAD.clone()
        .applyAxisAngle(UP, degToRad(-turn * out))
        .addScaledVector(UP, Math.tan(degToRad(tilt)))
        .normalize();
      const down = UP.clone().negate();
      down.addScaledVector(pointing, -down.dot(pointing)).normalize();
      const looking = down.applyAxisAngle(pointing, degToRad(-roll * out));
      const grip = turnOf([rest, palm], [pointing, looking]);

      // The forearm takes half of the twist, or the wrist would look like a wrung cloth.
      const straight = turnOf([lowerRest, hinge], [second, axis]);
      const twist = straight.clone().invert().multiply(grip);
      const about =
        2 *
        Math.atan2(
          new Vector3(twist.x, twist.y, twist.z).dot(lowerRest),
          twist.w,
        );
      const half = MathUtils.euclideanModulo(about + Math.PI, Math.PI * 2);
      straight.multiply(
        new Quaternion().setFromAxisAngle(lowerRest, (half - Math.PI) * 0.5),
      );
      face(lower, straight);
      face(hand, grip);

      for (const { index, joints } of fingers) {
        // The little finger closes most, the index stays a little open.
        const share = curl * (0.72 + index * 0.19) + fidget(index);
        const [near, middle, far] = joints;
        bend(near, 0, (1.5 - index) * 7 * spread * -out, -62 * share * out);
        bend(middle, 0, 0, -74 * share * out);
        bend(far, 0, 0, -42 * share * out);
      }
      const [root, near, far] = thumb;
      bend(root, 12 + 16 * curl, (-6 + 20 * curl) * out, 0);
      bend(near, 0, 18 * curl * out, 0);
      bend(far, 0, 26 * curl * out, 0);
    },
  };
}
export type Arm = NonNullable<ReturnType<typeof createArm>>;
