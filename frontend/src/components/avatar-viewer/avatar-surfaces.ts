import { Mesh, MeshStandardMaterial, type Object3D } from "three";

// Wrap only diffuse illumination. Three has already applied the light's
// shadow and distance attenuation here. Red light travels farther in skin.
// Dividing by (1 + width)^2 normalizes the integral of the wrapped cosine.
const skinLight = `
  void portraitDirect(const in IncidentLight light, const in vec3 pos,
      const in vec3 n, const in vec3 viewDir, const in vec3 coatNormal,
      const in PhysicalMaterial surface, inout ReflectedLight reflected) {
    RE_Direct_Physical(light, pos, n, viewDir, coatNormal, surface, reflected);
    float nl = dot(n, light.direction);
    vec3 width = vec3(0.34, 0.17, 0.10);
    vec3 wrapped = max(vec3(0.0), nl + width) / ((1.0 + width) * (1.0 + width));
    reflected.directDiffuse += light.color * BRDF_Lambert(surface.diffuseContribution)
      * (wrapped - saturate(nl)) * 0.38;
  }
  #undef RE_Direct
  #define RE_Direct portraitDirect
`;

// The original eye texture contains both iris and sclera. Shift the darker
// iris slightly below the corneal surface, without assuming fixed UV islands.
const eyeDepth = `
  #if defined(USE_MAP) && defined(USE_NORMALMAP_TANGENTSPACE)
    vec3 eyeView = normalize(vViewPosition);
    vec2 slope = vec2(dot(eyeView, tbn[0]), dot(eyeView, tbn[1]));
    float iris = 1.0 - smoothstep(0.06, 0.24, sampledDiffuseColor.g);
    vec3 inset = texture2D(map, vMapUv - slope * 0.012).rgb;
    diffuseColor.rgb *= mix(vec3(1.0), (inset + 0.01) / (sampledDiffuseColor.rgb + 0.01), iris);
  #endif
`;

const shading = {
  "v1:skin": `
    // Soft backscatter at grazing angles, strongest along lit ear and
    // cheek contours. Use the smooth normal so pores do not sparkle.
    float edge = 1.0 - saturate(dot(nonPerturbedNormal, geometryViewDir));
    float scatter = edge * edge * saturate(dot(nonPerturbedNormal, keyDirection) + 0.24);
    outgoingLight += diffuseColor.rgb * vec3(0.24, 0.072, 0.038) * keyColor * scatter;
    #ifdef USE_ROUGHNESSMAP
      // Keep highlights on moist surfaces narrow and let dry skin stay matte.
      float wet = 1.0 - smoothstep(0.36, 0.57, texelRoughness.g);
      float gloss = pow(saturate(dot(normal, normalize(keyDirection + geometryViewDir))), 58.0);
      outgoingLight += keyColor * wet * gloss * 0.022;
    #endif
  `,
  "v1:eyes": `
    // A smooth corneal reflection stays separate from the recessed iris.
    vec3 ray = reflect(-geometryViewDir, nonPerturbedNormal);
    float d = length(ray - keyDirection);
    float radius = clamp(fwidth(d) * 0.52, 0.13, 0.32);
    float glint = 1.0 - smoothstep(radius * 0.28, radius, d);
    float fresnel = pow(1.0 - saturate(dot(nonPerturbedNormal, geometryViewDir)), 5.0);
    outgoingLight += keyColor * (glint * (0.16 / radius) + fresnel * 0.035);
  `,
  "v1:hair": `
    #ifdef USE_NORMALMAP_TANGENTSPACE
      // Avaturn hair cards run along V. Project the bitangent onto the
      // normal-mapped surface. Degenerate UVs produce no extra sheen.
      vec3 strand = tbn[1] - normal * dot(tbn[1], normal);
      float len2 = dot(strand, strand);
      strand *= inversesqrt(max(len2, 1e-5));
      vec3 halfDir = normalize(keyDirection + geometryViewDir);
      float along = dot(strand, halfDir);
      // A narrow primary highlight and a broader shifted, pigmented lobe.
      float width = max(fwidth(along), 0.001);
      float sheen = pow(saturate(1.0 - along * along), 36.0);
      float shifted = along - 0.19;
      float secondary = pow(saturate(1.0 - shifted * shifted), 12.0);
      vec3 tint = mix(vec3(1.0), sqrt(diffuseColor.rgb), 0.55);
      outgoingLight += keyColor * (tint * sheen * 0.028 + diffuseColor.rgb * secondary * 0.07)
        * saturate(dot(normal, keyDirection)) * smoothstep(0.0, 0.02, len2)
        / (1.0 + 4.0 * width);
    #endif
  `,
};

function tune(material: MeshStandardMaterial, role: keyof typeof shading) {
  const chunk = "#include <opaque_fragment>";
  material.customProgramCacheKey = () => "rolecue-" + role;
  material.onBeforeCompile = (shader) => {
    let source = shader.fragmentShader;
    if (role === "v1:skin") {
      source = source.replace(
        "#include <lights_physical_pars_fragment>",
        "$&" + skinLight,
      );
    }
    if (role === "v1:eyes") {
      source = source.replace(
        "#include <normal_fragment_maps>",
        "$&" + eyeDepth,
      );
    }
    shader.fragmentShader = source.replace(
      chunk,
      `
      #if NUM_DIR_LIGHTS > 0
        vec3 keyDirection = directionalLights[0].direction;
        vec3 keyColor = directionalLights[0].color;
        ${shading[role]}
      #endif
      ${chunk}`,
    );
  };
}

const enhanced = new WeakSet<Object3D>();
export function hasAvatarSurfaces(scene: Object3D) {
  return enhanced.has(scene);
}

export function prepareAvatarSurfaces(scene: Object3D) {
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const materials = Array.isArray(node.material)
      ? node.material
      : [node.material];
    for (const material of materials) {
      if (!(material instanceof MeshStandardMaterial)) continue;
      const role: unknown = material.userData.roleCueSurface;
      if (role !== "v1:skin" && role !== "v1:eyes" && role !== "v1:hair")
        continue;
      tune(material, role);
      if (role === "v1:skin") enhanced.add(scene);
    }
  });
  if (!enhanced.has(scene)) return;
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const materials = Array.isArray(node.material)
      ? node.material
      : [node.material];
    // Transparent eyelash and eye occlusion cards would cast opaque rectangles.
    const solid = materials.every((material) => !material.transparent);
    node.castShadow = solid;
    node.receiveShadow = solid;
  });
}
