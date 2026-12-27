import { VRM, VRMHumanoid, type VRMHumanBones } from "@pixiv/three-vrm";
import { Bone, Group, Vector3 } from "three";
import {
  humanoidBones,
  restSkeleton,
  type HumanoidBone,
} from "../../../../../scripts/motions/vrma-writer";

/** A person of 1.7 m times `scale`. Files of VRM 0 look the other way. */
export function rig(scale = 1, metaVersion: "0" | "1" = "1") {
  const scene = new Group();
  const bones = {} as VRMHumanBones;
  const turned = metaVersion === "0" ? -1 : 1;
  for (const name of humanoidBones) {
    const node = new Bone();
    node.name = name;
    const { parent, offset } = restSkeleton[name];
    node.position
      .set(offset[0] * turned, offset[1], offset[2] * turned)
      .multiplyScalar(scale);
    (parent ? bones[parent]!.node : scene).add(node);
    bones[name] = { node };
  }
  const humanoid = new VRMHumanoid(bones);
  scene.add(humanoid.normalizedHumanBonesRoot);
  const vrm = new VRM({
    scene,
    humanoid,
    meta: {
      metaVersion,
      name: "test",
      authors: [],
      licenseUrl: "",
    } as VRM["meta"],
  });
  const at = (name: HumanoidBone) =>
    humanoid.getNormalizedBoneNode(name)!.getWorldPosition(new Vector3());
  return { vrm, at };
}

/** The same numbers for the same seed. */
export function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
