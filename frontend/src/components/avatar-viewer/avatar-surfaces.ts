import { Mesh, MeshStandardMaterial, SkinnedMesh, type Object3D } from "three";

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

// Converted models (Rocketbox, VALID) carry one matte material for face, teeth and clothes. Find the
// skin by its colour, so light can travel in it and it can shine a little while cloth stays dry.
const faceMask = `
  #include <map_fragment>
  {
    float warm = diffuseColor.g / max(diffuseColor.r, 1e-4);
    roleCueSkin = smoothstep(0.26, 0.36, warm) * (1.0 - smoothstep(0.74, 0.84, warm))
      * step(diffuseColor.b, diffuseColor.g) * smoothstep(0.02, 0.06, diffuseColor.r);
  }
`;
const faceRoughness = `
  #include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, 0.52, roleCueSkin);
`;

const shading = {
  "v1:face": `
    float faceEdge = 1.0 - saturate(dot(nonPerturbedNormal, geometryViewDir));
    float faceScatter = faceEdge * faceEdge
      * saturate(dot(nonPerturbedNormal, keyDirection) + 0.24);
    outgoingLight += diffuseColor.rgb * vec3(0.24, 0.072, 0.038) * keyColor
      * faceScatter * roleCueSkin;
  `,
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
    if (role === "v1:face") {
      source = source
        .replace("#include <map_fragment>", faceMask)
        .replace("#include <roughnessmap_fragment>", faceRoughness)
        .replace(
          "#include <lights_physical_pars_fragment>",
          "$&\nfloat roleCueSkin = 0.0;\n" +
            skinLight.replace("* 0.38;", "* 0.38 * roleCueSkin;"),
        );
    }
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

/** Textures stay sharp on a face that is seen at an angle. */
const ANISOTROPY = 8;
const materialsOf = (mesh: Mesh) =>
  Array.isArray(mesh.material) ? mesh.material : [mesh.material];

// The eyeballs are the triangles that the eye bones move. Give them their own wet material, or they
// stay as matte as the cheek around them, which reads as a doll.
function splitEyes(mesh: SkinnedMesh, eyes: ReadonlySet<Object3D>) {
  const { geometry, material, skeleton } = mesh;
  const { index, attributes } = geometry;
  const { skinIndex, skinWeight } = attributes;
  if (Array.isArray(material) || !index || !skinIndex || !skinWeight) return;
  if (!(material instanceof MeshStandardMaterial)) return;
  const bones = new Set(
    skeleton.bones.flatMap((bone, i) => (eyes.has(bone) ? [i] : [])),
  );
  if (!bones.size) return;
  const onEye = (vertex: number) => {
    let weight = 0;
    for (let i = 0; i < 4; i++)
      if (bones.has(skinIndex.getComponent(vertex, i)))
        weight += skinWeight.getComponent(vertex, i);
    return weight > 0.5;
  };
  const face: number[] = [];
  const eye: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    (corners.every(onEye) ? eye : face).push(...corners);
  }
  if (!eye.length || !face.length) return;
  geometry.setIndex([...face, ...eye]);
  geometry.clearGroups();
  geometry.addGroup(0, face.length, 0);
  geometry.addGroup(face.length, eye.length, 1);
  const wet = material.clone();
  wet.name = material.name + "_eyes";
  wet.roughness = 0.08;
  wet.normalMap = null;
  wet.userData = { roleCueSurface: "v1:eyes" };
  mesh.material = [material, wet];
}

/** Tags the skin and eyes of a converted model, which the converter left as plain matte materials. */
function tagConverted(scene: Object3D, eyes: ReadonlySet<Object3D>) {
  const meshes: Mesh[] = [];
  scene.traverse((node) => {
    if (node instanceof Mesh) meshes.push(node);
  });
  if (
    meshes.some((mesh) =>
      materialsOf(mesh).some((m) => m.userData.roleCueSurface),
    )
  )
    return;
  for (const mesh of meshes) {
    for (const material of materialsOf(mesh)) {
      if (!(material instanceof MeshStandardMaterial)) continue;
      if (/(^|_)(head|body)(_|$)/i.test(material.name) && !material.transparent)
        material.userData.roleCueSurface = "v1:face";
    }
    if (mesh instanceof SkinnedMesh) splitEyes(mesh, eyes);
  }
}

export function prepareAvatarSurfaces(
  scene: Object3D,
  eyes: ReadonlySet<Object3D> = new Set(),
) {
  tagConverted(scene, eyes);
  scene.traverse((node) => {
    if (node instanceof Mesh)
      for (const material of materialsOf(node))
        if (material instanceof MeshStandardMaterial)
          for (const map of [material.map, material.normalMap])
            if (map) map.anisotropy = ANISOTROPY;
  });
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const materials = Array.isArray(node.material)
      ? node.material
      : [node.material];
    for (const material of materials) {
      if (!(material instanceof MeshStandardMaterial)) continue;
      const role: unknown = material.userData.roleCueSurface;
      if (
        role !== "v1:skin" &&
        role !== "v1:face" &&
        role !== "v1:eyes" &&
        role !== "v1:hair"
      )
        continue;
      tune(material, role);
      // Cut-out hair gets soft strand edges from the antialiasing samples instead of stair steps.
      if (role === "v1:hair" && material.alphaTest > 0)
        material.alphaToCoverage = true;
      if (role === "v1:skin" || role === "v1:face") enhanced.add(scene);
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
