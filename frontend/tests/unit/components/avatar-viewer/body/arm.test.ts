import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createArm } from "@/components/avatar-viewer/body/arm";
import { createFigure } from "@/components/avatar-viewer/body/figure";
import { rests } from "@/components/avatar-viewer/body/gestures";
import { rig } from "./rig";

describe("createArm", () => {
  it.each([
    ["a T-pose", 0],
    ["a forearm that rests forward", 0.08],
  ])("puts the wrist where it is asked to with %s", (_, forward) => {
    const { vrm, at } = rig();
    vrm.humanoid.getNormalizedBoneNode("leftHand")!.position.z += forward;
    const figure = createFigure(vrm, 0);
    vrm.scene.updateWorldMatrix(true, true);
    const arm = createArm(vrm, figure, "left")!;
    const target = at("leftUpperArm").add(new Vector3(-0.08, -0.25, 0.3));

    arm.solve(target.clone(), rests.folded.left);
    vrm.scene.updateWorldMatrix(true, true);

    expect(at("leftHand").distanceTo(target)).toBeLessThan(0.005);
  });
});
