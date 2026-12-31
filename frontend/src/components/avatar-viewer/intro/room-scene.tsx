import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { VRM } from "@pixiv/three-vrm";
import { Vector3, type Group } from "three";
import { AvatarDirector, type AvatarPerformance } from "../avatar-director";
import { SeatedBody } from "../body/seated-body";
import { Interior, useRoom } from "../rooms/interior";
import type { RoomPack } from "../rooms/packs";
import type { IntroDirector } from "./director";
import { CandidateHands, HandsBoundary } from "./hands";
import { Pen } from "./pen";
import { doorAngle, duration, leverAngle, noticedTime } from "./timeline";
import { Walk } from "./walk";

const WELCOMING: AvatarPerformance = {
  state: "idle",
  emotion: { happy: 0.42 },
};

/**
 * The room with the interviewer in it, seen through the eyes of the Candidate. `director` is the clock:
 * before its end the Candidate walks in, after it they sit, and `performance` drives the interviewer.
 */
export function RoomScene({
  model,
  pack,
  director,
  performance,
  farewell = false,
  fov = 36,
  hands = true,
  onDirectorReady,
}: {
  model: VRM | null;
  pack: RoomPack;
  director: IntroDirector;
  performance?: AvatarPerformance;
  farewell?: boolean;
  /** The lens of the seated view. */
  fov?: number;
  hands?: boolean;
  onDirectorReady?: (director: AvatarDirector | null) => void;
}) {
  const room = useRoom(pack);
  const walk = useMemo(() => new Walk(room), [room]);
  const pen = useRef<Group>(null);
  const someone = useRef<{ body: SeatedBody; face: AvatarDirector } | null>(
    null,
  );
  const { reduced } = director;

  useLayoutEffect(() => {
    if (!model) return;
    const desk = new Vector3(0.2075, 0.7685, room.seat.z);
    const face = new AvatarDirector(model, Math.random, null);
    const body = new SeatedBody(
      model,
      {
        cushion: room.seat,
        desk,
        paper: new Vector3(0.392, 0.79, room.seat.z + 0.275),
      },
      reduced,
    );
    body.settle({ state: "idle" }, room.candidate);
    someone.current = { body, face };
    onDirectorReady?.(face);
    return () => {
      someone.current = null;
      onDirectorReady?.(null);
      face.dispose();
      body.dispose();
    };
  }, [model, room, reduced, onDirectorReady]);

  /** What the interviewer has done already in this entrance or farewell. */
  const done = useRef({ time: 0, farewell: 0 });
  const eyes = useMemo(() => new Vector3(), []);
  useFrame(({ camera }, delta) => {
    const { step: dt, snap } = director.advance(delta);
    const { time } = director;
    const { current: before } = done;
    room.door.rotation.set(0, doorAngle(time), 0);
    room.lever.rotation.set(0, 0, leverAngle(time));

    const now = someone.current;
    const entering = time < duration;
    if (now && model) {
      const { body, face } = now;
      const passed = (at: number) => before.time < at && time >= at && !snap;
      if (entering) {
        if (passed(noticedTime + 0.75)) body.nod(0.9);
        if (passed(3.15)) body.play("greet");
        if (passed(5.15)) body.play("offer");
      }
      if (farewell) {
        const since = before.farewell + dt;
        const at = (moment: number) =>
          before.farewell <= moment && since > moment;
        if (at(0.05)) body.nod(1);
        if (at(0.5)) body.play("greet");
        if (at(2.7)) body.nod(0.8);
        before.farewell = since;
      } else before.farewell = 0;
      const input =
        entering || farewell || !performance ? WELCOMING : performance;
      const mood = entering && time < noticedTime ? "writing" : undefined;
      if (snap)
        for (let i = 0; i < 24; i++)
          body.update(0.05, input, camera.position, mood);
      body.update(dt, input, camera.position, mood);
      face.updateSeated(
        Math.min(dt, 0.05),
        input,
        reduced,
        body.look,
        body.feeling,
      );
      if (pen.current) {
        pen.current.position.copy(body.pen.tip);
        pen.current.quaternion.copy(body.pen.along);
      }
      model.update(Math.min(dt, 0.05));
      model.humanoid
        .getNormalizedBoneNode("head")!
        .getWorldPosition(eyes)
        .setY(eyes.y + 0.03);
    } else eyes.copy(room.focus);
    before.time = time;

    walk.place(camera, time, dt, eyes, fov, { snap, still: reduced });
    if (director.playing) director.audio?.update(camera, room, director.sounds);
  });

  return (
    <>
      <Interior room={room} />
      {model && (
        <>
          <primitive object={model.scene} dispose={null} />
          <Pen ref={pen} />
        </>
      )}
      {hands && !reduced && (
        <HandsBoundary>
          <CandidateHands room={room} director={director} />
        </HandsBoundary>
      )}
    </>
  );
}
