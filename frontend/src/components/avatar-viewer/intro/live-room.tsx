import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import type { VRM } from "@pixiv/three-vrm";
import type { AvatarDirector, AvatarPerformance } from "../avatar-director";
import type { ExecutiveScene } from "../avatar-viewer";
import type { EnvironmentStatus } from "../environment/environment-state";
import { slowWindow } from "../rooms/quality";
import { IntroDirector } from "./director";
import { RoomScene } from "./room-scene";
import { duration, seatedTime } from "./timeline";

/** The room of a real session. */
export default function LiveRoom({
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
  const { entering, finish, onSeated } = entrance;
  const [director] = useState(() => new IntroDirector(reduced, finish));
  const [slow] = useState(slowWindow);
  const lowered = useRef(false);
  // Suspense has resolved the room and its light. Wait one more frame so the first draw (including
  // shader compilation) is behind us.
  const frames = useRef(0);
  const seated = useRef(false);
  useFrame(({ setDpr }, dt) => {
    if (!lowered.current && slow(dt)) {
      lowered.current = true;
      setDpr(0.8);
    }
    if (++frames.current === 2) {
      onStatus?.({ state: "ready" });
      if (entering && reduced) finish();
    }
    if (!entering || reduced || seated.current || director.time < seatedTime)
      return;
    seated.current = true;
    onSeated?.();
  });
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
  }, [director, entering, reduced]);
  useEffect(() => {
    if (reset) director.settle();
  }, [director, reset]);
  return (
    <RoomScene
      pack={entrance.pack}
      model={model}
      director={director}
      performance={performance}
      farewell={entrance.farewell}
      fov={close ? 24 : 30}
      onDirectorReady={onDirectorReady}
    />
  );
}
