import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  ShaderLib,
  Texture,
} from "three";
import { expect, it } from "vitest";
import { bakeLight } from "@/components/avatar-viewer/rooms/baked-light";

function room() {
  const root = new Group();
  const light = new Object3D();
  light.name = "Light";
  light.userData.peak = 3;
  const wall = new Mesh(new BufferGeometry(), new MeshStandardMaterial());
  wall.geometry.setAttribute(
    "uv1",
    new BufferAttribute(new Float32Array(6), 2),
  );
  const glass = new Mesh(new BufferGeometry(), new MeshStandardMaterial());
  root.add(light, wall, glass);
  return { root, wall, glass };
}

it("gives the light map to what has a place in it, at the strength Blender stored", () => {
  const { root, wall, glass } = room();
  const map = new Texture();
  bakeLight(root, map);
  expect(map.channel).toBe(1);
  expect(wall.material.lightMap).toBe(map);
  expect(wall.material.lightMapIntensity).toBeCloseTo(3 * Math.PI);
  expect(glass.material.lightMap).toBeNull();
});

// The change is a replacement of text in three's shader: an update of three must not drop it silently.
it("takes the lamps and the ambient light of the scene off the room", () => {
  const { root, wall } = room();
  bakeLight(root, new Texture());
  const shader = { fragmentShader: ShaderLib.physical.fragmentShader };
  wall.material.onBeforeCompile(shader as never, null as never);
  expect(shader.fragmentShader).toContain("#undef RE_Direct\n");
  expect(shader.fragmentShader).not.toContain(
    "#include <lights_fragment_maps>",
  );
  expect(shader.fragmentShader).not.toContain(
    "irradiance += getIBLIrradiance( geometryNormal );",
  );
});
