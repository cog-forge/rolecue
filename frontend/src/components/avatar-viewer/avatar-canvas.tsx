"use client";

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import { PortraitLights } from "./portrait-lights";
import { hasAvatarSurfaces } from "./avatar-surfaces";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, OrbitControls } from "@react-three/drei";
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { Box3, Vector3, PerspectiveCamera } from "three";
import { loadVrm, VrmLoadError, type VrmLoadErrorKind } from "./load-vrm";
import { interviewFraming, restingEyeY } from "./interview-framing";
import { useReducedMotion } from "motion/react";
import { AvatarDirector, type AvatarPerformance } from "./avatar-director";
import { poseIdle } from "./pose";
import type { AvatarModelSource, ExecutiveScene } from "./avatar-viewer";
import { EnvironmentLayer } from "./environment/environment-layer";
import type { EnvironmentStatus } from "./environment/environment-state";
import type { EnvironmentScene } from "./environment/scenes";

const LiveExecutive = lazy(() => import("./intro/live-executive"));
export type CanvasStatus =
  | { state: "loading" }
  | { state: "ready" }
  | { state: "error"; kind: VrmLoadErrorKind }
  | { state: "fallback" };

// Loaded only through next/dynamic (ssr: false), so three and three-vrm stay out of route bundles.
export default function AvatarCanvas({
  executive,
  performance,
  onDirectorReady,
  access,
  resetSignal,
  onStatus,
  presentation = "preview",
  cameraView = "conversation",
  atmosphere = "warm",
  environment,
  onEnvironmentStatus,
  keyboardLabel,
}: {
  executive?: ExecutiveScene;
  performance?: AvatarPerformance;
  onDirectorReady?: (director: AvatarDirector | null) => void;
  access: AvatarModelSource;
  presentation?: "preview" | "interview";
  cameraView?: "conversation" | "close";
  atmosphere?: "warm" | "daylight" | "evening";
  resetSignal: number;
  onStatus: (status: CanvasStatus) => void;
  /** A photographic room to stand the interviewer in; the backdrop behind the canvas shows until it's ready. */
  environment?: EnvironmentScene;
  onEnvironmentStatus?: (status: EnvironmentStatus) => void;
  keyboardLabel?: string;
}) {
  const reducedMotion = useReducedMotion() ?? true;
  const [vrm, setVrm] = useState<VRM | null>(null);
  const [litScene, setLitScene] = useState<EnvironmentScene | null>(null);
  const handleEnvironmentStatus = useCallback(
    (status: EnvironmentStatus) => {
      setLitScene(status.state === "ready" ? (environment ?? null) : null);
      onEnvironmentStatus?.(status);
    },
    [environment, onEnvironmentStatus],
  );
  // The room's own light rig replaces the studio lights once its photo is on screen.
  const light = litScene === environment ? litScene?.light : undefined;

  useEffect(() => {
    const abort = new AbortController();
    let loaded: VRM | null = null;
    onStatus({ state: "loading" });
    loadVrm(access, abort.signal)
      .then((result) => {
        loaded = result;
        poseIdle(result);
        setVrm(result);
        onStatus({ state: "ready" });
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        onStatus({
          state: "error",
          kind: error instanceof VrmLoadError ? error.kind : "invalid",
        });
      });
    return () => {
      abort.abort();
      setVrm(null);
      if (loaded) VRMUtils.deepDispose(loaded.scene);
    };
  }, [access, onStatus]);

  if (executive)
    return (
      <Canvas
        shadows="percentage"
        dpr={[1, 1.5]}
        camera={{ fov: 36, near: 0.035, far: 50 }}
        gl={{ antialias: true }}
      >
        <ContextLifecycle onStatus={onStatus} />
        <Suspense fallback={null}>
          {vrm && (
            <LiveExecutive
              model={vrm}
              entrance={executive}
              onStatus={onEnvironmentStatus}
              reduced={reducedMotion}
              close={cameraView === "close"}
              reset={resetSignal}
              performance={performance}
              onDirectorReady={onDirectorReady}
            />
          )}
        </Suspense>
      </Canvas>
    );
  const portrait = vrm && hasAvatarSurfaces(vrm.scene);
  return (
    <Canvas
      shadows={portrait ? "percentage" : false}
      frameloop={
        performance && (!reducedMotion || performance.state === "speaking")
          ? "always"
          : "demand"
      }
      dpr={[1, 2]}
      camera={{ fov: 30, near: 0.05, far: 50, position: [0, 1.3, 4] }}
      gl={{ antialias: true, alpha: true }}
      fallback={null}
    >
      <ContextLifecycle onStatus={onStatus} />
      {environment && (
        <EnvironmentLayer
          key={environment.backplate}
          scene={environment}
          onStatus={handleEnvironmentStatus}
        />
      )}
      {portrait ? (
        <PortraitLights
          light={light}
          focusY={1.45}
          studio={{
            fill: atmosphere === "evening" ? 1.1 : 1.6,
            key: atmosphere === "daylight" ? 2.3 : 1.8,
            rim: 1.5,
          }}
        />
      ) : light ? (
        <>
          <hemisphereLight args={[light.sky, light.ground, light.ambient]} />
          <directionalLight
            position={[1.5, 3, 2.5]}
            color={light.key}
            intensity={light.keyIntensity}
          />
          <directionalLight
            position={[-3, 2, -2]}
            color={light.rim}
            intensity={light.rimIntensity}
          />
        </>
      ) : (
        <>
          <hemisphereLight
            args={[
              atmosphere === "warm" ? "#fff4e5" : "#eef4ff",
              "#77706a",
              atmosphere === "evening" ? 1.1 : 1.6,
            ]}
          />
          <directionalLight
            position={[1.5, 3, 2.5]}
            intensity={atmosphere === "daylight" ? 2.3 : 1.8}
          />
          {presentation === "interview" && (
            <directionalLight
              position={[-3, 2, -2]}
              color="#dce9ff"
              intensity={1.5}
            />
          )}
        </>
      )}
      {vrm && (
        <Scene
          performance={performance}
          onDirectorReady={onDirectorReady}
          reducedMotion={reducedMotion}
          vrm={vrm}
          resetSignal={resetSignal}
          immersive={presentation === "interview"}
          close={cameraView === "close"}
          keyboardLabel={keyboardLabel}
        />
      )}
    </Canvas>
  );
}

function ContextLifecycle({
  onStatus,
}: {
  onStatus: (status: CanvasStatus) => void;
}) {
  const canvas = useThree((state) => state.gl.domElement);
  useEffect(() => {
    const lost = (event: Event) => {
      event.preventDefault();
      onStatus({ state: "fallback" });
    };
    canvas.addEventListener("webglcontextlost", lost);
    return () => canvas.removeEventListener("webglcontextlost", lost);
  }, [canvas, onStatus]);
  return null;
}

function Scene({
  performance,
  onDirectorReady,
  reducedMotion,
  vrm,
  resetSignal,
  immersive,
  close,
  keyboardLabel,
}: {
  performance?: AvatarPerformance;
  onDirectorReady?: (director: AvatarDirector | null) => void;
  reducedMotion: boolean;
  vrm: VRM;
  resetSignal: number;
  immersive: boolean;
  close: boolean;
  keyboardLabel?: string;
}) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const camera = useThree((state) => state.camera);
  const invalidate = useThree((state) => state.invalidate);
  const canvas = useThree((state) => state.gl.domElement);
  const viewport = useThree((state) => state.size);
  // Measure once per model. Preview frames the full body; interview frames the upper body.
  const frame = useMemo(() => {
    const box = new Box3().setFromObject(vrm.scene);
    return {
      target: box.getCenter(new Vector3()),
      size: Math.max(box.getSize(new Vector3()).y, 0.5),
      floor: box.min.y,
      eyeLevel: restingEyeY(vrm.humanoid),
    };
  }, [vrm]);

  useEffect(() => {
    const { target, size } = frame;
    const framing = interviewFraming(
      size,
      frame.floor,
      window.innerWidth,
      viewport.height,
      close,
      frame.eyeLevel,
    );
    const focus = immersive
      ? new Vector3(target.x, framing.targetY, target.z)
      : target;
    camera.position.set(
      target.x,
      immersive ? framing.eyeY : target.y + size * 0.05,
      target.z + (immersive ? framing.distance : size * 2.1),
    );
    if (camera instanceof PerspectiveCamera) {
      if (immersive)
        camera.setViewOffset(
          viewport.width,
          viewport.height,
          0,
          framing.offsetY,
          viewport.width,
          viewport.height,
        );
      else camera.clearViewOffset();
      camera.updateProjectionMatrix();
    }
    camera.lookAt(focus);
    if (controls.current) {
      controls.current.target.copy(focus);
      controls.current.update();
      controls.current.saveState();
    }
    invalidate();
  }, [
    frame,
    camera,
    invalidate,
    immersive,
    close,
    viewport.width,
    viewport.height,
  ]);

  useEffect(() => {
    if (resetSignal === 0) return;
    controls.current?.reset();
    invalidate();
  }, [resetSignal, invalidate]);

  useEffect(() => {
    if (!keyboardLabel) return;
    const orbit = controls.current;
    if (!orbit) return;
    const step = Math.PI / 12;
    const zoomStep = 0.87;
    const actions = new Map([
      [
        "ArrowLeft",
        () => orbit.setAzimuthalAngle(orbit.getAzimuthalAngle() - step),
      ],
      [
        "ArrowRight",
        () => orbit.setAzimuthalAngle(orbit.getAzimuthalAngle() + step),
      ],
      ["ArrowUp", () => orbit.setPolarAngle(orbit.getPolarAngle() - step)],
      ["ArrowDown", () => orbit.setPolarAngle(orbit.getPolarAngle() + step)],
      ["+", () => orbit.dollyIn(zoomStep)],
      ["-", () => orbit.dollyOut(zoomStep)],
    ]);
    function move(event: KeyboardEvent) {
      const action = actions.get(event.key);
      if (!action) return;
      event.preventDefault();
      action();
      invalidate();
    }
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "group");
    canvas.setAttribute("aria-label", keyboardLabel);
    canvas.addEventListener("keydown", move);
    return () => {
      canvas.removeAttribute("tabindex");
      canvas.removeAttribute("role");
      canvas.removeAttribute("aria-label");
      canvas.removeEventListener("keydown", move);
    };
  }, [canvas, keyboardLabel, invalidate]);

  const director = useRef<AvatarDirector | null>(null);
  const performing = performance !== undefined;
  useEffect(() => {
    if (!performing) return;
    const instance = new AvatarDirector(vrm);
    director.current = instance;
    onDirectorReady?.(instance);
    return () => {
      director.current = null;
      onDirectorReady?.(null);
      instance.dispose();
    };
  }, [vrm, performing, onDirectorReady]);
  useEffect(() => {
    invalidate();
  }, [performance, reducedMotion, invalidate]);
  useFrame((_, delta) => {
    if (director.current && performance)
      director.current.update(delta, performance, reducedMotion);
    else vrm.update(Math.min(delta, 1 / 30));
  });

  return (
    <>
      <primitive object={vrm.scene} />
      {!immersive && (
        <ContactShadows
          position={[frame.target.x, frame.floor + 0.002, frame.target.z]}
          scale={frame.size * 1.4}
          opacity={0.38}
          blur={2.2}
          far={frame.size * 0.6}
          frames={1}
        />
      )}
      <OrbitControls
        ref={controls}
        makeDefault
        enablePan={false}
        enableZoom={!immersive}
        minAzimuthAngle={immersive ? -0.25 : -Infinity}
        maxAzimuthAngle={immersive ? 0.25 : Infinity}
        minPolarAngle={immersive ? Math.PI * 0.4 : 0}
        maxPolarAngle={immersive ? Math.PI * 0.55 : Math.PI}
        // Damping keeps rendering after the drag ends; with frameloop="demand" that would burn
        // frames on slow (software WebGL) devices for no visible benefit.
        enableDamping={false}
        minDistance={frame.size * 0.6}
        maxDistance={frame.size * 4}
      />
    </>
  );
}
