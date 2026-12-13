import { Stationery } from "./stationery";
import type { VRM } from "@pixiv/three-vrm";
import {
  CatmullRomCurve3,
  Mesh,
  Group,
  MathUtils,
  Quaternion,
  Vector3,
} from "three";
import { position, reach } from "@/components/avatar-viewer/motions/limb-ik";
import { seatedAt } from "@/components/avatar-viewer/motions/entrance";

const smooth = MathUtils.smoothstep;
const up = new Vector3(0, 1, 0);
const forward = new Vector3(1, 0, 0);
const across = new Vector3(0, 0, 1);
export const reviewEnd = seatedAt + 18;

const samples = 144;
const sides = 4;
function stroke(line: number, u: number) {
  const wave = (65 + line * 11) * u;
  return new Vector3(
    -0.023 -
      0.022 * line +
      0.0021 * Math.sin(wave) +
      0.001 * Math.sin(2.3 * wave),
    0.0127,
    -0.055 + 0.092 * u + 0.0014 * Math.cos(wave),
  );
}
const paths = [0, 1].map(
  (i) =>
    new CatmullRomCurve3(
      Array.from({ length: samples + 1 }, (_, j) => stroke(i, j / samples)),
    ),
);

export function Dossier() {
  return (
    <>
      <Stationery />
      {paths.map((path, i) => (
        <mesh key={i} name={"ink" + i}>
          <tubeGeometry args={[path, samples, 0.00048, sides, false]} />
          <meshStandardMaterial color="#233966" />
        </mesh>
      ))}
      <group name="pen">
        <mesh position={[0, 0.076, 0]} castShadow>
          <cylinderGeometry args={[0.006, 0.005, 0.135, 12]} />
          <meshStandardMaterial color="#142233" roughness={0.25} />
        </mesh>
        <mesh position={[0, 0.005, 0]}>
          <cylinderGeometry args={[0.004, 0.0007, 0.01, 12]} />
          <meshStandardMaterial color="#ebbf78" metalness={0.6} />
        </mesh>
        <mesh position={[0, 0.143, 0]}>
          <cylinderGeometry args={[0.0063, 0.0063, 0.009, 12]} />
          <meshStandardMaterial color="#ebbf78" metalness={0.6} />
        </mesh>
        <mesh position={[0, 0.114, -0.006]}>
          <boxGeometry args={[0.003, 0.054, 0.002]} />
          <meshStandardMaterial color="#e6b966" metalness={0.64} />
        </mesh>
      </group>
    </>
  );
}

// Evaluate from the playhead so scrubbing backwards also restores the pen and ink.
export function poseDossier(
  model: VRM,
  folder: Group,
  seconds: number,
  scale: number,
) {
  const rig = model.humanoid;
  const t = seconds - seatedAt;
  const windowWeight = (start: number, end: number, ramp: number) =>
    smooth(t, start, start + ramp) * (1 - smooth(t, end - ramp, end));
  const thinking = windowWeight(1, 5, 0.95);
  const writing = windowWeight(7, 14, 0.95);
  const lift = windowWeight(7.95, 13.05, 0.68);
  const seated = smooth(seconds, 11.8, 13.2);
  const yaw = (-Math.PI / 2) * (1 - smooth(seconds, 6.9, 7.88));
  const facing = new Quaternion().setFromAxisAngle(up, yaw);
  const neck = rig.getNormalizedBoneNode("neck");
  const head = rig.getNormalizedBoneNode("head")!;
  neck?.rotateX(0.23 * writing);
  head.rotateX(0.45 * writing + 0.13 * thinking);
  head.rotateY(-0.09 * thinking + 0.06 * writing);
  const upper = rig.getNormalizedBoneNode("leftUpperArm")!;
  const lower = rig.getNormalizedBoneNode("leftLowerArm")!;
  const hand = rig.getNormalizedBoneNode("leftHand")!;
  // Keep the folder out of the door arm's path, then bring it to the
  // midline. The arm and cover share this constraint through the turn.
  const doorway = 1 - smooth(seconds, 0.75, 1.7);
  const wrist = new Vector3(
    0.303 + 0.017 * seated + 0.082 * writing,
    -0.267 + 0.018 * seated + 0.026 * writing,
    0.035 + 0.06 * writing - 0.08 * doorway,
  )
    .multiplyScalar(scale)
    .applyQuaternion(facing)
    .add(position(upper));
  reach(
    upper,
    lower,
    hand,
    wrist,
    new Vector3(-0.6, -1, -0.95).applyQuaternion(facing),
  );
  folder.quaternion
    .copy(facing)
    .multiply(
      new Quaternion().setFromAxisAngle(
        across,
        0.55 - 0.21 * seated + 0.014 * writing,
      ),
    );
  folder.position
    .set(0.071, 0.046, 0.143 + 0.009 * doorway)
    .applyQuaternion(folder.quaternion)
    .add(position(hand));
  hand.quaternion
    .copy(lower.getWorldQuaternion(new Quaternion()).invert())
    .multiply(folder.quaternion)
    .multiply(new Quaternion().setFromAxisAngle(up, -0.39))
    .multiply(new Quaternion().setFromAxisAngle(across, 0.16))
    .multiply(new Quaternion().setFromAxisAngle(forward, Math.PI));
  // The walking and seated clips curl the free fingers differently.
  // Keep the supporting fingers below the rigid cover throughout both.
  for (const finger of ["Index", "Middle", "Ring", "Little"] as const) {
    for (const segment of ["Proximal", "Intermediate", "Distal"] as const)
      rig
        .getNormalizedBoneNode(`left${finger}${segment}`)
        ?.quaternion.setFromAxisAngle(across, -0.035);
  }
  rig
    .getNormalizedBoneNode("leftThumbMetacarpal")
    ?.rotation.set(0, 0.42, -1.05);
  rig.getNormalizedBoneNode("leftThumbProximal")?.rotation.set(0, 1.61, 0.8);
  const pen = folder.getObjectByName("pen")!;
  const reset = smooth(t, 10.48, 10.8);
  const tip = new Vector3();
  for (const [line, path] of paths.entries()) {
    const progress = MathUtils.clamp((t - 8.8 - 2 * line) / 1.68, 0, 1);
    const ink = folder.getObjectByName("ink" + line);
    if (ink instanceof Mesh)
      ink.geometry.setDrawRange(0, Math.floor(progress * samples) * sides * 6);
    tip.addScaledVector(path.getPointAt(progress), line ? reset : 1 - reset);
  }
  tip.y += 0.014 * Math.sin(Math.PI * reset) ** 2;
  pen.position.set(-0.067, 0.016, 0.103).lerp(tip, lift);
  pen.position.y += 0.046 * Math.sin(Math.PI * lift);
  pen.rotation.set(0.58 * lift, 0, -Math.PI / 2 + lift * (Math.PI / 2 - 0.3));
  if (!writing && !thinking) return;
  const arm = rig.getNormalizedBoneNode("rightUpperArm")!;
  const elbow = rig.getNormalizedBoneNode("rightLowerArm")!;
  const palm = rig.getNormalizedBoneNode("rightHand")!;
  const orientation = thinking
    ? new Quaternion()
        .setFromAxisAngle(up, -0.87)
        .multiply(new Quaternion().setFromAxisAngle(across, -1.31))
    : new Quaternion()
        .setFromAxisAngle(up, Math.PI + 0.63)
        .multiply(new Quaternion().setFromAxisAngle(across, 0.12));
  // Locate the grip on the shaft in world space. Solve for the wrist
  // using this rig's actual wrist-to-knuckle offset.
  const index = rig.getNormalizedBoneNode("rightIndexProximal");
  const offset = index
    ? index.position.clone()
    : new Vector3(-0.08, 0, 0.02).multiplyScalar(scale);
  const grip = pen.localToWorld(new Vector3(0, 0.042, 0));
  const target = thinking
    ? position(head).add(
        new Vector3(0.108, -0.151, 0.064).multiplyScalar(scale),
      )
    : grip
        .add(new Vector3(-0.01, 0.024, 0.014).multiplyScalar(scale))
        .sub(offset.applyQuaternion(orientation));
  const weight = writing + thinking;
  reach(
    arm,
    elbow,
    palm,
    position(palm)
      .lerp(target, weight)
      .add(
        new Vector3(0.08, 0.025, 0.045).multiplyScalar(
          scale * Math.sin(Math.PI * weight),
        ),
      ),
    position(elbow)
      .sub(position(arm))
      .normalize()
      .lerp(new Vector3(0.18, -1, 0.84), weight),
  );
  palm.quaternion.slerp(
    elbow.getWorldQuaternion(new Quaternion()).invert().multiply(orientation),
    weight,
  );
  for (const finger of ["Index", "Middle", "Ring", "Little"] as const) {
    for (const segment of ["Proximal", "Intermediate", "Distal"] as const) {
      const joint = rig.getNormalizedBoneNode(`right${finger}${segment}`);
      joint?.quaternion.slerp(
        new Quaternion().setFromAxisAngle(
          across,
          segment === "Intermediate" ? 1.12 : thinking ? 0.85 : 0.49,
        ),
        weight,
      );
    }
  }
}
