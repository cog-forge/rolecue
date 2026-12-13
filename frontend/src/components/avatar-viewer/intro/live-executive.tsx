import { useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useThree } from "@react-three/fiber";
import { type Camera, PerspectiveCamera } from "three";
import type { VRM } from "@pixiv/three-vrm";
import type { AvatarDirector, AvatarPerformance } from "../avatar-director";
import type { EnvironmentStatus } from "../environment/environment-state";
import type { ExecutiveScene } from "../avatar-viewer";
import { loadEntrance } from "../motions/entrance";
import { EntranceScene } from "./entrance-scene";
import { IntroDirector } from "./director";
import { duration } from "./timeline";

function frame(camera: Camera, close: boolean) {
  if (!(camera instanceof PerspectiveCamera)) return;
  camera.clearViewOffset();
  camera.fov = close ? 27 : 36;
  camera.updateProjectionMatrix();
}

export default function LiveExecutive({
  model,
  entrance,
  onStatus,
  reduced,
  close,
  reset,
  performance,
  onDirectorReady,
}: {
  model: VRM;
  entrance: ExecutiveScene;
  onStatus?: (status: EnvironmentStatus) => void;
  reduced: boolean;
  close: boolean;
  reset: number;
  performance?: AvatarPerformance;
  onDirectorReady?: (director: AvatarDirector | null) => void;
}) {
  const { entering, finish } = entrance;
  const [director] = useState(() => new IntroDirector(reduced, finish, false));
  const clock = useRef(0);
  const motion = useQuery({
    queryKey: ["avatar", "entrance"],
    queryFn: ({ signal }) => loadEntrance(signal),
    retry: false,
    staleTime: Infinity,
  });
  useLayoutEffect(() => {
    if (motion.data) onStatus?.({ state: "ready" });
    else onStatus?.({ state: "loading", progress: 0 });
  }, [motion.data, onStatus]);
  const { camera, gl } = useThree();
  useLayoutEffect(() => {
    if (!entering || reduced) {
      if (director.time < duration) director.seek(duration, true);
      if (entering) finish();
      return;
    }
    director.enableAudio();
    return () => {
      director.audio?.dispose();
      director.audio = undefined;
    };
  }, [director, entering, reduced, finish]);
  useLayoutEffect(() => {
    frame(camera, close && !entering);
    const canvas = gl.domElement;
    let timer: number | undefined;
    const center = () => director.rig.pointer.set(0, 0);
    center();
    function look(e: PointerEvent) {
      if (reduced || e.pointerType !== "mouse") return;
      const rect = canvas.getBoundingClientRect();
      director.rig.pointer.set(
        (2 * (e.clientX - rect.left)) / rect.width - 1,
        (2 * (e.clientY - rect.top)) / rect.height - 1,
      );
      clearTimeout(timer);
      timer = window.setTimeout(center, 2600);
    }
    canvas.addEventListener("pointermove", look);
    canvas.addEventListener("pointerleave", center);
    return () => {
      clearTimeout(timer);
      canvas.removeEventListener("pointermove", look);
      canvas.removeEventListener("pointerleave", center);
    };
  }, [camera, gl, reset, close, director, entering, reduced]);
  if (motion.error) throw motion.error;
  if (!motion.data) return null;
  return (
    <>
      <EntranceScene
        model={model}
        preview={{ clip: motion.data, time: clock }}
        director={director}
        presence={!reduced}
        live={entering ? undefined : performance}
        onDirectorReady={onDirectorReady}
      />
      <primitive object={model.scene} dispose={null} />
    </>
  );
}
