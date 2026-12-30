import { useLayoutEffect, useMemo } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import {
  EquirectangularReflectionMapping,
  Object3D,
  TextureLoader,
  type Scene,
  type Texture,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { useReducedMotion } from "motion/react";
import { roomAnchors } from "./anchors";
import { bakeLight } from "./baked-light";
import type { RoomPack } from "./packs";

export function useRoom(pack: RoomPack) {
  const { scene } = useLoader(GLTFLoader, pack.asset);
  const light = useLoader(TextureLoader, pack.light);
  return useMemo(() => {
    bakeLight(scene, light);
    // Share immutable mesh buffers and textures, never animated transforms.
    const root = scene.clone();
    return {
      root,
      pack,
      plant: root.getObjectByName("Olive"),
      ...roomAnchors(root),
    };
  }, [scene, light, pack]);
}
export type Room = ReturnType<typeof useRoom>;

function mountReflections(scene: Scene, hdr: Texture, around: number) {
  const { environment, environmentIntensity } = scene;
  hdr.mapping = EquirectangularReflectionMapping;
  scene.environment = hdr;
  scene.environmentIntensity = around;
  return () => {
    scene.environment = environment;
    scene.environmentIntensity = environmentIntensity;
  };
}

export function Interior({ room }: { room: Room }) {
  const { root, pack, plant, seat } = room;
  const reduced = useReducedMotion();
  const hdr = useLoader(HDRLoader, pack.environment);
  const scene = useThree((s) => s.scene);
  useLayoutEffect(
    () => mountReflections(scene, hdr, pack.around),
    [scene, hdr, pack.around],
  );
  useFrame(({ clock }) => {
    // Two slow gusts flex the crown around the soil line. The plant is cloned per room.
    const t = clock.elapsedTime;
    plant?.rotation.set(
      0,
      0,
      reduced ? 0 : 0.006 * Math.sin(1.31 * t) + 0.003 * Math.sin(2.17 * t),
    );
  });
  const target = useMemo(() => {
    const node = new Object3D();
    node.position.set(seat.x + 0.15, 1.08, seat.z);
    return node;
  }, [seat]);
  return (
    <>
      <primitive object={root} dispose={null} />
      <primitive object={target} />
      <directionalLight
        {...pack.key}
        target={target}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-0.95}
        shadow-camera-right={0.95}
        shadow-camera-bottom={-0.95}
        shadow-camera-top={0.95}
        shadow-camera-near={0.5}
        shadow-camera-far={9}
        shadow-normalBias={0.004}
        shadow-bias={-0.0004}
        shadow-radius={5}
      />
      <directionalLight {...pack.back} target={target} />
      {/* A soft light from the Candidate's side, for the face and a glint in the eyes. The room is
          painted with its own light and does not take this one. */}
      <directionalLight
        position={[seat.x + 2.6, 1.75, seat.z + 0.7]}
        color="#fff1e6"
        intensity={0.55}
        target={target}
      />
      {/* The room is painted with its light, so what the hands take away is drawn on top of it. */}
      <mesh
        rotation-x={-Math.PI / 2}
        position={[0.666, 0.7892, seat.z]}
        receiveShadow
        renderOrder={1}
      >
        <planeGeometry args={[0.9, 1.9]} />
        <shadowMaterial
          transparent
          opacity={0.32}
          color={pack.shadow}
          depthWrite={false}
        />
      </mesh>
    </>
  );
}
