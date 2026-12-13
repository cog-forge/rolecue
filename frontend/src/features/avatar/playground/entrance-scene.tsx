import { useLayoutEffect, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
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

import {
  executive,
  type RoomPack,
} from "@/components/avatar-viewer/rooms/packs";
export type Preview = { clip: VRMAnimation; time: RefObject<number> };
export type View =
  "follow" | "candidate" | "wide" | "door" | "desk" | "latch" | "profile";
export function EntranceScene({
  model,
  pack = executive,
  preview,
  view = "follow",
}: {
  model: VRM | null;
  pack?: RoomPack;
  preview?: Preview;
  view?: View;
}) {
  const folder = useRef<Group>(null);
  const room = useRoom(pack);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    invalidate();
  }, [view, preview, invalidate, model]);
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
  useFrame(({ camera }, dt) => {
    const body = player.current;
    const t = body && preview ? body.update(preview.time.current) : 0;
    room.door.rotation.set(0, doorAngle(t), 0);
    room.lever.rotation.set(0, 0, leverAngle(t));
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
    if (!model || !body) return;
    if (folder.current && preview)
      poseDossier(model, folder.current, preview.time.current, body.scale);
    const blink = [1.82, 5.89, 9.76, 13.62, 15.98].reduce(
      (peak, at) =>
        Math.max(peak, 1 - MathUtils.smoothstep(Math.abs(t - at), 0, 0.1)),
      0,
    );
    model.expressionManager?.setValue("blink", blink);
    model.expressionManager?.setValue(
      "happy",
      0.32 + 0.24 * Math.sin(Math.PI * MathUtils.smoothstep(t, 7.8, 10.8)),
    );
    model.update(Math.min(dt, 0.05));
  });
  return (
    <>
      <Interior room={room} />
      {model && preview && (
        <group ref={folder}>
          <Dossier />
        </group>
      )}
    </>
  );
}
