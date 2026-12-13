import { describe, expect, it } from "vitest";
import { Group, Mesh, MeshStandardMaterial, ShaderLib } from "three";
import {
  hasAvatarSurfaces,
  prepareAvatarSurfaces,
} from "@/components/avatar-viewer/avatar-surfaces";

function part(role?: string, transparent = false) {
  const material = new MeshStandardMaterial({ transparent });
  material.userData.roleCueSurface = role;
  return new Mesh(undefined, material);
}

describe("Avaturn material profile", () => {
  it.each([
    ["v1:skin", "portraitDirect"],
    ["v1:eyes", "vec3 inset", "float glint"],
    ["v1:hair", "vec3 strand"],
  ])(
    "installs the %s shader on the bundled Three.js material",
    (role, ...markers) => {
      const mesh = part(role);
      prepareAvatarSurfaces(mesh);
      const shader = { ...ShaderLib.standard };
      const compile = mesh.material.onBeforeCompile;
      // The hook only rewrites GLSL. Playwright compiles it in a real WebGL context.
      compile(
        shader as Parameters<typeof compile>[0],
        {} as Parameters<typeof compile>[1],
      );
      for (const marker of markers)
        expect(shader.fragmentShader).toContain(marker);
      expect(shader.fragmentShader).toContain("#include <opaque_fragment>");
      expect(shader.vertexShader).toEqual(ShaderLib.standard.vertexShader);
    },
  );

  it("leaves legacy models and unknown versions on their original lighting", () => {
    const model = new Group();
    const face = part("v2:skin");
    const legacy = part();
    const original = face.material.onBeforeCompile;
    model.add(face, legacy);
    prepareAvatarSurfaces(model);
    expect(hasAvatarSurfaces(model)).toBe(false);
    expect(face.material.onBeforeCompile).toBe(original);
    expect(legacy.castShadow).toBe(false);
  });
  it("shades transparent hair without casting solid hair cards or changing lens opacity", () => {
    const model = new Group();
    const hair = part("v1:hair", true);
    const lens = part(undefined, true);
    const original = lens.material.onBeforeCompile;
    model.add(part("v1:skin"), hair, lens);
    prepareAvatarSurfaces(model);
    expect(hair.material.customProgramCacheKey()).toBe("rolecue-v1:hair");
    expect(hair.material.transparent).toBe(true);
    expect(hair.castShadow).toBe(false);
    expect(lens.material.onBeforeCompile).toBe(original);
    expect(lens.castShadow).toBe(false);
  });

  it("separates surface programs, preserves the opaque pass and excludes transparent cards from shadows", () => {
    const model = new Group();
    const skin = part("v1:skin"),
      eyes = part("v1:eyes"),
      hair = part("v1:hair"),
      lash = part(undefined, true);
    model.add(skin, hair, eyes, lash);
    prepareAvatarSurfaces(model);
    expect(hasAvatarSurfaces(model)).toBe(true);
    expect(
      new Set(
        [skin, eyes, hair].map((mesh) => mesh.material.customProgramCacheKey()),
      ).size,
    ).toBe(3);
    expect(ShaderLib.standard.fragmentShader).toContain(
      "#include <opaque_fragment>",
    );
    expect(skin.receiveShadow).toBe(true);
    expect(hair.castShadow).toBe(true);
    expect(lash.castShadow).toBe(false);
    expect(lash.receiveShadow).toBe(false);
  });
});
