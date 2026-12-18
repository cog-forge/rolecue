import { farewellPose, frameFarewell } from "../motions/farewell";
import { AvatarDirector, type AvatarPerformance } from "../avatar-director";
import {
  applyGreeting,
  blinkAt,
} from "@/components/avatar-viewer/intro/greeting";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { IntroDirector } from "@/components/avatar-viewer/intro/director";
import {
  Presence,
  PresenceBoundary,
} from "@/components/avatar-viewer/intro/presence";
import { Dossier, poseDossier } from "./dossier";
import { Group, MathUtils, Vector3 } from "three";
import type { VRM } from "@pixiv/three-vrm";
import type { VRMAnimation } from "@pixiv/three-vrm-animation";
import {
  doorAngle,
  leverAngle,
  entrancePlayer,
} from "@/components/avatar-viewer/motions/entrance";
import { Interior, useRoom } from "@/components/avatar-viewer/rooms/interior";

import { defaultRoom } from "@/features/interview/components/room-backgrounds";
import type { RoomPack } from "@/components/avatar-viewer/rooms/packs";
export type Preview = { clip: VRMAnimation; time: RefObject<number> };
export type View =
  "follow" | "candidate" | "wide" | "door" | "desk" | "latch" | "profile";
export function EntranceScene({
  model,
  pack = defaultRoom.pack,
  preview,
  view = "follow",
  director,
  presence,
  farewell,
  live,
  onDirectorReady,
}: {
  model: VRM | null;
  pack?: RoomPack;
  preview?: Preview;
  view?: View;
  director?: IntroDirector;
  presence?: boolean;
  farewell?: boolean;
  live?: AvatarPerformance;
  onDirectorReady?: (director: AvatarDirector | null) => void;
}) {
  const folder = useRef<Group>(null);
  const room = useRoom(pack);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    invalidate();
  }, [view, preview, invalidate, model]);
  const face = useRef<AvatarDirector | null>(null);
  const seated = !!live;
  useLayoutEffect(() => {
    if (!seated || !model) return;
    const next = new AvatarDirector(model, Math.random, null);
    face.current = next;
    onDirectorReady?.(next);
    return () => {
      face.current = null;
      onDirectorReady?.(null);
      next.dispose();
    };
  }, [seated, model, onDirectorReady]);
  const player = useRef<ReturnType<typeof entrancePlayer> | null>(null);
  const clip = preview?.clip;
  useLayoutEffect(() => {
    if (!model || !clip) return;
    const body = entrancePlayer(model, clip, room);
    player.current = body;
    return () => {
      player.current = null;
      body.dispose();
    };
  }, [model, clip, room]);
  const gl = useThree((s) => s.gl);
  useLayoutEffect(() => {
    const exposure = gl.toneMappingExposure;
    return () => {
      gl.toneMappingExposure = exposure;
      if (room.chair) room.chair.position.x = 0;
      if (model && director) applyGreeting(model);
    };
  }, [director, gl, room, model]);
  const goodbye = useRef(0);
  useFrame(({ camera, gl }, dt) => {
    const body = player.current;
    const motion = director?.advance(dt) ?? preview?.time.current ?? 0;
    goodbye.current = farewell ? goodbye.current + dt : 0;
    const pose = farewell ? farewellPose(goodbye.current) : undefined;
    const t = body && preview ? body.update(pose?.chair ?? motion, pose) : 0;
    room.door.rotation.set(0, doorAngle(t), 0);
    room.lever.rotation.set(0, 0, leverAngle(t));
    if (!director) {
      const pos = room.candidate.clone(),
        focus = room.focus.clone();
      if (view === "profile" && model && body) {
        const shoulder = model.humanoid
          .getNormalizedBoneNode("rightUpperArm")!
          .getWorldPosition(new Vector3());
        focus
          .copy(shoulder)
          .add(new Vector3(0.27, -0.056, -0.14).multiplyScalar(body.scale));
        pos
          .copy(focus)
          .add(new Vector3(-0.4, 0.41, 0.77).multiplyScalar(body.scale));
      } else if (view === "desk") {
        pos.fromArray(pack.desk.position);
        focus.fromArray(pack.desk.target);
      } else if (view === "latch") {
        pos.fromArray(pack.latch);
        room.lever.getWorldPosition(focus);
        focus.y += 0.04;
      } else if (view === "door") {
        pos.fromArray(pack.entry.position);
        focus.fromArray(pack.entry.target);
      } else if (view === "wide") {
        pos.fromArray(pack.wide.position);
        focus.fromArray(pack.wide.target);
      } else if (view === "follow" && model && body) {
        const hip = model.humanoid
          .getNormalizedBoneNode("hips")!
          .getWorldPosition(new Vector3());
        const walk = MathUtils.smoothstep(t, 1.1, 6.8);
        const sit = MathUtils.smoothstep(t, 11.8, 14.4);
        pos
          .lerpVectors(
            new Vector3().fromArray(pack.start),
            new Vector3().fromArray(pack.walk),
            walk,
          )
          .lerp(room.candidate, sit);
        focus
          .lerpVectors(
            new Vector3().fromArray(pack.entry.target),
            new Vector3(
              hip.x,
              0.88 + 0.18 * MathUtils.smoothstep(t, 5.25, 7),
              hip.z,
            ),
            MathUtils.smoothstep(t, 1, 3),
          )
          .lerp(room.focus, sit);
      }
      camera.position.copy(pos);
      camera.lookAt(focus);
    }
    if (!model || !body) return;
    if (folder.current && preview)
      poseDossier(
        model,
        folder.current,
        director?.poseTime(motion) ?? motion,
        body.scale,
      );
    const blink = blinkAt(motion);
    model.expressionManager?.setValue("blink", blink);
    model.expressionManager?.setValue(
      "happy",
      0.32 + 0.24 * Math.sin(Math.PI * MathUtils.smoothstep(t, 7.8, 10.8)),
    );
    if (director)
      gl.toneMappingExposure = director.render(camera, room, model, motion, dt);
    if (live && director)
      face.current?.updateSeated(
        Math.min(dt, 0.05),
        live,
        director.reduced,
        room.candidate,
      );
    if (farewell) frameFarewell(model, camera, goodbye.current, dt);
    model.update(Math.min(dt, 0.05));
  });
  return (
    <>
      <Interior room={room} />
      {director && presence && room.desk && (
        <PresenceBoundary>
          <Presence desk={room.desk} />
        </PresenceBoundary>
      )}
      {model && preview && (
        <group ref={folder}>
          <Dossier />
        </group>
      )}
    </>
  );
}
