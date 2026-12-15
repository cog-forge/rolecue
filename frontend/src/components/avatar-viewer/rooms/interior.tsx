import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import {
  EquirectangularReflectionMapping,
  Mesh,
  Object3D,
  type Scene,
  type DirectionalLight,
  type Texture,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { useReducedMotion } from "motion/react";
import { sunlight } from "./daylight";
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
    return {
      root,
      pack,
      olive: root.getObjectByName("Olive"),
      ...roomAnchors(root),
    };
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
  const { root, pack, olive } = room;
  const reduced = useReducedMotion();
  const sun = useRef<DirectionalLight>(null);
  useFrame(({ clock }) => {
    if (sun.current && pack.cloudAttenuation)
      sun.current.intensity = sunlight(pack, clock.elapsedTime, !!reduced);
    if (!olive) return;
    // Two slow gusts flex the crown around the soil line. The tree is
    // cloned per room, so preview and interview clocks stay independent.
    const t = clock.elapsedTime;
    const angle = reduced
      ? 0
      : 0.006 * Math.sin(1.31 * t) + 0.003 * Math.sin(2.17 * t);
    olive.rotation.set(0, 0, angle);
  });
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
        ref={sun}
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
        shadow-radius={4}
        shadow-intensity={0.84}
      />
      <directionalLight {...pack.fill} />
    </>
  );
}
