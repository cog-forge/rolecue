import { useMemo } from "react";
import { Object3D } from "three";
import type { EnvironmentScene } from "./environment/scenes";

// One shadow map covers the head and upper torso. Keep the photographic room's
// palette and HDR; the standalone studio has no environment light.
export function PortraitLights({
  light,
  focusY,
  studio,
}: {
  light?: EnvironmentScene["light"];
  focusY: number;
  studio?: { key: number; fill: number; rim: number };
}) {
  const target = useMemo(() => {
    const point = new Object3D();
    point.position.y = focusY;
    return point;
  }, [focusY]);
  const fill = light?.ambient ?? studio?.fill ?? 1.6;
  const key = light?.keyIntensity ?? studio?.key ?? 1.8;
  const rim = light?.rimIntensity ?? studio?.rim ?? 1.5;
  return (
    <>
      <primitive object={target} />
      <hemisphereLight
        args={[
          light?.sky ?? "#fff9f4",
          light?.ground ?? "#aa918b",
          fill * 0.65,
        ]}
      />
      <directionalLight
        target={target}
        position={[-2, focusY + 1.65, 3.2]}
        color={light?.key ?? "#fff4e7"}
        intensity={key * 1.34}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-0.86}
        shadow-camera-right={0.86}
        shadow-camera-top={0.86}
        shadow-camera-bottom={-0.86}
        shadow-camera-near={1}
        shadow-camera-far={7}
        shadow-normalBias={0.003}
        shadow-bias={-0.00025}
        shadow-radius={3}
        shadow-intensity={0.65}
      />
      <directionalLight
        target={target}
        position={[2.8, focusY + 1.1, 1.2]}
        color="#dfedff"
        intensity={fill * 0.46}
      />
      <directionalLight
        target={target}
        position={[1.4, focusY + 1.5, -2]}
        color={light?.rim ?? "#dbeaff"}
        intensity={rim * 1.53}
      />
    </>
  );
}
