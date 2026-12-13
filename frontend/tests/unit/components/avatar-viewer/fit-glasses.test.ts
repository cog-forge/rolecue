// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
} from "three";
import { fitGlasses } from "@/components/avatar-viewer/fit-glasses";

function sample(depth: number) {
  const scene = new Group();
  function surface(name: string, xyz: number[]) {
    const geometry = new BufferGeometry();
    const positions = new Float32BufferAttribute(xyz, 3);
    geometry.setAttribute("position", positions);
    geometry.setIndex([0, 1, 2]);
    const mesh = new Mesh(geometry, new MeshBasicMaterial());
    mesh.material.name = name;
    scene.add(mesh);
    return positions;
  }
  surface("Head", [-0.08, 0, depth, 0.08, 0, depth, 0, 0.1, depth]);
  const rim = surface(
    "avaturn_glasses_0_material",
    [0, 0.03, 0.08, 0.05, 0.03, 0.08, 0.07, 0.04, -0.04],
  );
  const lenses = surface(
    "avaturn_glasses_1_material",
    [-0.05, 0.02, 0.08, 0.05, 0.02, 0.08, 0, 0.04, 0.08],
  );
  return { scene, rim, lenses };
}
describe("glasses in Avaturn bind space", () => {
  it("clears the brow, preserves the earpiece and does not drift on a second pass", () => {
    const { scene, rim, lenses } = sample(0.089);
    fitGlasses(scene);
    fitGlasses(scene);
    expect(rim.getZ(0)).toBeCloseTo(0.0905, 5);
    expect(lenses.getZ(0)).toBeCloseTo(rim.getZ(0), 6);
    expect(rim.getZ(2)).toBeCloseTo(-0.04, 6);
  });
  it("keeps a clear frame in place", () => {
    const { scene, rim } = sample(0.07);
    fitGlasses(scene);
    expect(rim.getZ(0)).toBeCloseTo(0.08, 6);
  });
});
