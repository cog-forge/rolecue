import { useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { slowWindow } from "../rooms/quality";
import { useFrame, useThree } from "@react-three/fiber";
import { type Camera, PerspectiveCamera } from "three";
import type { VRM } from "@pixiv/three-vrm";
import type { AvatarDirector, AvatarPerformance } from "../avatar-director";
import type { EnvironmentStatus } from "../environment/environment-state";
import type { ExecutiveScene } from "../avatar-viewer";
import { loadEntrance } from "../motions/entrance";
import { EntranceScene } from "./entrance-scene";
import { IntroDirector } from "./director";
import { duration, seatedTime } from "./timeline";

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
  const [slow] = useState(slowWindow);
  const lowered = useRef(false);
  const clock = useRef(0);
  const motion = useQuery({
    queryKey: ["avatar", "entrance"],
    queryFn: ({ signal }) => loadEntrance(signal),
    retry: false,
    staleTime: Infinity,
  });
  // Suspense has resolved the room, lighting and motion. Wait one more
  // frame so the first draw (including shader compilation) is behind us.
  const frames = useRef(0);
  const seated = useRef(false);
  useFrame(({ setDpr }, dt) => {
    if (!motion.data) return;
    if (!lowered.current && slow(dt)) {
      lowered.current = true;
      setDpr(0.8);
    }
    if (++frames.current === 2) {
      onStatus?.({ state: "ready" });
      if (entering && reduced) finish();
    }
    if (
      entering &&
      !reduced &&
      !seated.current &&
      director.time >= seatedTime
    ) {
      seated.current = true;
      entrance.onSeated?.();
    }
  });
  const camera = useThree((state) => state.camera);
  useLayoutEffect(() => {
    if (!entering || reduced) {
      if (director.time < duration) director.seek(duration, true);
      return;
    }
    director.enableAudio();
    return () => {
      director.audio?.dispose();
      director.audio = undefined;
    };
  }, [director, entering, reduced, finish]);
  useLayoutEffect(() => {
    if (entrance.farewell) {
      // Reframe the seated pose if an upload or the closing audio outlasts the shot.
      return () => director.seek(duration, true);
    }
    frame(camera, close && !entering);
  }, [camera, reset, close, entering, entrance.farewell, director]);
  if (motion.error) throw motion.error;
  if (!motion.data) return null;
  return (
    <>
      <EntranceScene
        pack={entrance.pack}
        model={model}
        preview={{ clip: motion.data, time: clock }}
        director={director}
        presence={!reduced}
        farewell={entrance.farewell}
        live={entering ? undefined : performance}
        onDirectorReady={onDirectorReady}
      />
      <primitive object={model.scene} dispose={null} />
    </>
  );
}
