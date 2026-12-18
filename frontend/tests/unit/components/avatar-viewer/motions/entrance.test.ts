// @vitest-environment node
import { roomBackgrounds } from "@/features/interview/components/room-backgrounds";
import { farewellPose } from "@/components/avatar-viewer/motions/farewell";
import { poseDossier } from "@/components/avatar-viewer/intro/dossier";
import { roomAnchors } from "@/components/avatar-viewer/rooms/anchors";
import { readFile } from "node:fs/promises";
import { Bone, Group, Mesh, Vector3, SkinnedMesh } from "three";
import { VRM, VRMHumanoid, type VRMHumanBones } from "@pixiv/three-vrm";
import { describe, expect, it } from "vitest";
import { parseVrma } from "@/components/avatar-viewer/motions/motion-library";
import {
  armrest,
  entrancePlayer,
  handleAt,
  doorAngle,
  leverAngle,
  seatedAt,
} from "@/components/avatar-viewer/motions/entrance";
import { position } from "@/components/avatar-viewer/motions/limb-ik";
import {
  humanoidBones,
  restSkeleton,
} from "../../../../../scripts/motions/vrma-writer";

const data = await readFile("public/motions/entrance.vrma");
const clip = await parseVrma(
  data.buffer.slice(data.byteOffset, data.byteOffset + data.length),
);

function rig(scale: number, armScale: number) {
  const scene = new Group();
  const bones = {} as VRMHumanBones;
  for (const name of humanoidBones) {
    const node = new Bone();
    node.name = name;
    const { parent, offset } = restSkeleton[name];
    node.position
      .fromArray(offset)
      .multiplyScalar(scale * (/LowerArm|Hand/.test(name) ? armScale : 1));
    (parent ? bones[parent]!.node : scene).add(node);
    bones[name] = { node };
  }
  const humanoid = new VRMHumanoid(bones);
  scene.add(humanoid.normalizedHumanBonesRoot);
  return new VRM({
    scene,
    humanoid,
    meta: { metaVersion: "1", name: "test", authors: [], licenseUrl: "" },
  });
}
describe("entrance VRMA", () => {
  it("retains the root and both leg chains separately from speech clips", () => {
    expect(data.length).toBeLessThan(256 * 1024);
    expect(clip.duration).toBeCloseTo(497 / 30);
    expect(clip.humanoidTracks.translation.has("hips")).toBe(true);
    for (const bone of [
      "hips",
      "leftFoot",
      "rightFoot",
      "leftLowerLeg",
      "rightLowerLeg",
    ] as const)
      expect(clip.humanoidTracks.rotation.has(bone)).toBe(true);
  });
  it.each([0.91, 1.1])(
    "keeps the head upright and the dossier clear through sitting at scale %s",
    (scale) => {
      const model = rig(scale, 1);
      const player = entrancePlayer(model, clip);
      const folder = new Group(),
        pen = new Mesh();
      pen.name = "pen";
      folder.add(pen);
      const head = model.humanoid.getNormalizedBoneNode("head")!;
      const chest = model.humanoid.getNormalizedBoneNode("chest")!;
      const previous = new Vector3();
      for (let f = 300; f <= 433; f++) {
        const t = player.update(f / 30);
        poseDossier(model, folder, t, player.scale);
        const gaze = head.getWorldDirection(new Vector3());
        expect(gaze.x).toBeGreaterThan(0.84);
        if (f > 300) expect(gaze.angleTo(previous)).toBeLessThan(0.12);
        previous.copy(gaze);
        expect(folder.worldToLocal(position(chest)).x).toBeLessThan(-0.16);
      }
      player.dispose();
    },
  );
  it("restores the clipped pen and the same writing pose after seeking", () => {
    const model = rig(1, 1);
    const player = entrancePlayer(model, clip);
    const folder = new Group();
    for (const name of ["pen", "ink0", "ink1"]) {
      const child = new Mesh();
      child.name = name;
      folder.add(child);
    }
    function seek(seconds: number) {
      const t = seatedAt + seconds;
      player.update(t);
      poseDossier(model, folder, t, player.scale);
      return position(model.humanoid.getNormalizedBoneNode("rightHand")!);
    }
    // Do not switch elbow planes abruptly when IK starts or releases.
    for (const boundary of [1, 5, 7, 14]) {
      seek(boundary - 1 / 60);
      const elbow = model.humanoid.getNormalizedBoneNode("rightLowerArm")!;
      const before = position(elbow);
      seek(boundary + 1 / 60);
      expect(position(elbow).distanceTo(before)).toBeLessThan(0.01);
    }
    const pen = folder.getObjectByName("pen")!;
    seek(0);
    const clipped = pen.position.clone();
    const wrist = seek(10);
    expect(pen.position.distanceTo(clipped)).toBeGreaterThan(0.07);
    const shoulder = position(
      model.humanoid.getNormalizedBoneNode("rightUpperArm")!,
    );
    const elbow = position(
      model.humanoid.getNormalizedBoneNode("rightLowerArm")!,
    );
    expect(wrist.x - shoulder.x).toBeGreaterThan(0.22);
    expect(elbow.z).toBeGreaterThan(shoulder.z);
    expect(
      (folder.getObjectByName("ink0") as Mesh).geometry.drawRange.count,
    ).toBeGreaterThan(0.5);
    expect(
      (folder.getObjectByName("ink1") as Mesh).geometry.drawRange.count,
    ).toBe(0);
    seek(15);
    expect(pen.position.distanceTo(clipped)).toBeLessThan(0.001);
    seek(3);
    expect(
      (folder.getObjectByName("ink0") as Mesh).geometry.drawRange.count,
    ).toBe(0);
    expect(seek(10).distanceTo(wrist)).toBeLessThan(0.001);
    player.dispose();
  });
  it.each([
    [0.91, 1.04],
    [1.1, 0.98],
  ])("retargets at scale %s and relative arm length %s", (scale, armScale) => {
    const model = rig(scale, armScale);
    const mesh = new SkinnedMesh();
    model.scene.add(mesh);
    const body = entrancePlayer(model, clip);
    const joint = (name: keyof VRMHumanBones) =>
      position(model.humanoid.getNormalizedBoneNode(name)!);
    const at = (frame: number) => body.update(frame / 30);
    expect(mesh.frustumCulled).toBe(false);
    at(24);
    const grip = joint("rightIndexProximal");
    expect(
      grip.distanceTo(handleAt(24 / 30).multiplyScalar(scale)),
    ).toBeLessThan(0.01);
    at(130);
    const plant = joint("leftFoot");
    for (let i = 131; i <= 136; i++) {
      at(i);
      expect(joint("leftFoot").distanceTo(plant)).toBeLessThan(0.001);
    }
    at(270);
    expect(joint("rightHand").y).toBeGreaterThan(joint("neck").y);
    const foot = joint("rightFoot");
    const standing = joint("hips");
    at(450);
    expect(joint("rightFoot").distanceTo(foot)).toBeLessThan(0.001);
    expect(standing.y - joint("hips").y).toBeGreaterThan(0.28 * scale);
    expect(joint("hips").z).toBeGreaterThan(4 * scale);
    for (const frame of [390, 415, 433, 465, 496]) {
      at(frame);
      const knees = joint("rightLowerLeg").z - joint("leftLowerLeg").z;
      expect(knees).toBeGreaterThan(0.3 * scale);
      for (const side of ["left", "right"] as const) {
        const wrist = joint(`${side}Hand`).sub(body.chair).divideScalar(scale);
        expect(wrist.z).toBeCloseTo(
          side === "left" ? -armrest.side : armrest.side,
          2,
        );
        expect(wrist.y - armrest.height).toBeCloseTo(0.029, 2);
        expect(wrist.x).toBeLessThan(armrest.front);
      }
      expect(Math.abs(joint("head").z - joint("hips").z)).toBeLessThan(
        0.06 * scale,
      );
    }
    body.update(seatedAt);
    const head = joint("head");
    body.update(clip.duration - 0.00001);
    expect(joint("head").distanceTo(head)).toBeLessThan(0.001);
    at(24);
    expect(joint("rightIndexProximal").distanceTo(grip)).toBeLessThan(0.00001);
    body.dispose();
    expect(mesh.frustumCulled).toBe(true);
    expect(joint("hips").z).toBeCloseTo(0);
  });
});

describe.each(roomBackgrounds)("$title contacts", ({ pack }) => {
  it.each([0.91, 1.1])(
    "keeps room geometry fixed for rig scale %s",
    async (scale) => {
      const bytes = await readFile("public" + pack.asset);
      const json = JSON.parse(
        bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString(),
      );
      expect(json.skins).toBeUndefined();
      expect(json.animations).toBeUndefined();
      expect(
        (json.images ?? []).every((image: { uri?: string }) => !image.uri),
      ).toBe(true);
      const root = new Group();
      function add(index: number, parent: Group) {
        const node = json.nodes[index],
          object = new Group();
        object.name = node.name;
        if (node.translation) object.position.fromArray(node.translation);
        if (node.rotation) object.quaternion.fromArray(node.rotation);
        parent.add(object);
        for (const child of node.children ?? []) add(child, object);
      }
      for (const index of json.scenes[json.scene].nodes) add(index, root);
      const anchors = roomAnchors(root);
      const model = rig(scale, 1);
      const joint = (name: keyof VRMHumanBones) =>
        position(model.humanoid.getNormalizedBoneNode(name)!);
      const player = entrancePlayer(model, clip, anchors);
      for (const frame of [19, 25, 32]) {
        const t = player.update(frame / 30);
        anchors.door.rotation.y = doorAngle(t);
        anchors.lever.rotation.z = leverAngle(t);
        const actual = position(root.getObjectByName("Handle")!);
        expect(actual.distanceTo(handleAt(t, anchors))).toBeLessThan(0.0001);
        expect(joint("rightIndexProximal").distanceTo(actual)).toBeLessThan(
          0.012,
        );
      }
      expect(leverAngle(0.6)).toBeGreaterThan(0.25);
      expect(doorAngle(0.6)).toBe(0);
      expect(leverAngle(1.4)).toBe(0);
      expect(doorAngle(3.6)).toBeGreaterThan(1.5);
      expect(doorAngle(6)).toBe(0);
      for (let f = 75; f <= 95; f++) {
        player.update(f / 30);
        expect(Math.abs(joint("hips").x + 0.055)).toBeLessThan(0.05);
      }
      // A reused quaternion from Stop Walking used to snap the shoulders
      // twice per entrance despite constant root velocity.
      const chest = (frame: number) => {
        player.update(frame / 30);
        return joint("chest");
      };
      for (let frame = 71; frame <= 154; frame++) {
        const delta = chest(frame - 0.5)
          .add(chest(frame + 0.5))
          .addScaledVector(chest(frame), -2);
        expect(delta.length()).toBeLessThan(0.006);
      }
      let previous = 0;
      for (let f = 70; f <= 155; f++) {
        player.update(f / 30);
        const hip = joint("hips");
        if (previous) expect(hip.z - previous).toBeCloseTo(0.038, 2);
        previous = hip.z;
        expect(joint("leftFoot").x).toBeGreaterThan(joint("rightFoot").x);
        expect(
          model.humanoid
            .getNormalizedBoneNode("head")!
            .getWorldDirection(new Vector3()).z,
        ).toBeGreaterThan(0.95);
      }
      for (const start of [70, 87, 104, 121, 138]) {
        const foot = start % 2 ? "leftFoot" : "rightFoot";
        player.update(start / 30);
        const planted = joint(foot);
        for (let frame = start + 1; frame <= start + 14; frame++) {
          player.update(frame / 30);
          expect(joint(foot).distanceTo(planted)).toBeLessThan(0.001);
        }
      }
      player.update(seatedAt);
      expect(joint("hips").sub(anchors.seat).length()).toBeCloseTo(
        0.102 * scale,
        3,
      );
      for (const [i, side] of (["left", "right"] as const).entries()) {
        const wrist = joint(`${side}Hand`).sub(anchors.arms[i]);
        expect(wrist.y).toBeCloseTo(0.029 * scale, 3);
        expect(Math.hypot(wrist.x, wrist.z)).toBeLessThan(0.001);
      }
      player.dispose();
    },
  );
});

it.each([0.91, 1.1])(
  "stands before waving, with planted feet at scale %s",
  (scale) => {
    const model = rig(scale, 1);
    const player = entrancePlayer(model, clip);
    const bone = (
      name: "hips" | "rightFoot" | "leftFoot" | "rightHand" | "head",
    ) => position(model.humanoid.getNormalizedBoneNode(name)!);
    player.update(seatedAt);
    const seat = bone("hips"),
      left = bone("leftFoot"),
      right = bone("rightFoot");
    let waved = false;
    for (let frame = 0; frame <= 142; frame++) {
      const pose = farewellPose(frame / 30);
      player.update(pose.chair, pose);
      expect(bone("leftFoot").distanceTo(left)).toBeLessThan(0.025);
      expect(bone("rightFoot").distanceTo(right)).toBeLessThan(0.025);
      if (frame >= 78) {
        expect(bone("hips").y - seat.y).toBeGreaterThan(0.23 * scale);
        if (bone("rightHand").y > bone("head").y) waved = true;
      }
    }
    expect(waved).toBe(true);
    player.dispose();
  },
);
