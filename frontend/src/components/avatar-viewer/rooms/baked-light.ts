import {
  Mesh,
  MeshStandardMaterial,
  ShaderChunk,
  SRGBColorSpace,
  type Object3D,
  type Texture,
} from "three";

// The light map holds every lamp and the light between the walls already. Reflections stay.
const BAKED_MAPS = ShaderChunk.lights_fragment_maps.replace(
  "irradiance += getIBLIrradiance( geometryNormal );",
  "",
);

/** Lights the room with what Blender calculated (scripts/rooms/light.py) instead of with lamps. */
export function bakeLight(root: Object3D, light: Texture) {
  const peak: unknown = root.getObjectByName("Light")?.userData.peak;
  light.flipY = false;
  light.channel = 1;
  light.colorSpace = SRGBColorSpace;
  root.traverse((node) => {
    if (!(node instanceof Mesh) || !node.geometry.hasAttribute("uv1")) return;
    const material: unknown = node.material;
    if (!(material instanceof MeshStandardMaterial)) return;
    material.lightMap = light;
    // The map holds radiance and three wants irradiance.
    material.lightMapIntensity = (Number(peak) || 1) * Math.PI;
    material.customProgramCacheKey = () => "baked-room";
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <lights_physical_pars_fragment>",
          "$&\n#undef RE_Direct\n",
        )
        .replace("#include <lights_fragment_maps>", BAKED_MAPS);
    };
  });
}
