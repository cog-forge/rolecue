import { useLayoutEffect, useMemo } from "react";
import { useLoader, useThree } from "@react-three/fiber";
import {
  EquirectangularReflectionMapping,
  Mesh,
  Object3D,
  type Scene,
  type Texture,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { roomAnchors } from "./anchors";

import type { RoomPack } from "./packs";

export function useRoom(pack: RoomPack) {
  const { scene } = useLoader(GLTFLoader, pack.asset);
  return useMemo(() => {
    // Share immutable mesh buffers and textures, never animated transforms.
    const root = scene.clone();
    root.traverse((o) => {
      if (o instanceof Mesh) {
        o.castShadow = !pack.unshadowed.includes(o.material.name);
        o.receiveShadow = o.material.name !== pack.sky;
      }
    });
    return { root, pack, ...roomAnchors(root) };
  }, [scene, pack]);
}

function mountLighting(scene: Scene, hdr: Texture, reflection: number) {
  const previous = scene.environment,
    intensity = scene.environmentIntensity;
  hdr.mapping = EquirectangularReflectionMapping;
  scene.environment = hdr;
  scene.environmentIntensity = reflection;
  return () => {
    scene.environment = previous;
    scene.environmentIntensity = intensity;
  };
}

export function Interior({ room }: { room: ReturnType<typeof useRoom> }) {
  const { root, pack } = room;
  const hdr = useLoader(HDRLoader, pack.environment);
  const scene = useThree((s) => s.scene);
  useLayoutEffect(
    () => mountLighting(scene, hdr, pack.reflection),
    [scene, hdr, pack.reflection],
  );
  const target = useMemo(() => {
    const node = new Object3D();
    node.position.fromArray(pack.target);
    return node;
  }, [pack]);
  return (
    <>
      <primitive object={root} dispose={null} />
      <primitive object={target} />
      {pack.lamps.map((lamp, i) => (
        <pointLight key={i} {...lamp} />
      ))}
      <hemisphereLight args={pack.ambient} />
      <directionalLight
        position={pack.sun}
        target={target}
        color={pack.sunColor}
        intensity={pack.sunPower}
        castShadow
        shadow-mapSize={[1536, 1536]}
        shadow-camera-left={-3.7}
        shadow-camera-right={3.7}
        shadow-camera-bottom={-3.7}
        shadow-camera-top={3.7}
        shadow-camera-far={16}
        shadow-normalBias={0.003}
        shadow-bias={-0.00015}
        shadow-radius={3}
      />
      <directionalLight {...pack.fill} />
    </>
  );
}
