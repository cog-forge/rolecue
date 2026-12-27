import { Component, useMemo, useRef, type ReactNode } from "react";
import { extend, useFrame, useLoader } from "@react-three/fiber";
import {
  Euler,
  MathUtils,
  Mesh,
  Quaternion,
  Vector3,
  type Group,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { Room } from "../rooms/interior";
import type { IntroDirector } from "./director";
import { reachAt } from "./timeline";

const Rounded = extend(RoundedBoxGeometry);
const smooth = MathUtils.smoothstep;

// The optional hand mesh must never block a seated interview on a failed request.
export class HandsBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Where the bar of the handle lies in the closed hand, in its own metres. */
const PALM = new Vector3(0.049, 0.03, -0.004);
/** The fingers of the file point to -x. At the door they point ahead and the arm comes from above. */
const AT_DOOR = new Quaternion().setFromEuler(
  new Euler(0.46, Math.PI / 2 - 0.12, 0, "YXZ"),
);
/** Out of the picture, below the eyes and to the side. */
const AWAY = new Vector3(0.34, -0.62, 0.05);

type Pose = { place: Vector3; turn: Quaternion };

/** Hands of the Candidate: the left one opens the door, and both come to rest next to a notebook. */
export function CandidateHands({
  room,
  director,
}: {
  room: Room;
  director: IntroDirector;
}) {
  const { scene } = useLoader(GLTFLoader, "/intro/hand.glb");
  const [left, right] = useMemo(
    () =>
      [0, 1].map(() => {
        const hand = scene.clone();
        hand.traverse((node) => {
          // Each hand bends on its own.
          if (node instanceof Mesh && node.morphTargetInfluences)
            node.morphTargetInfluences = [...node.morphTargetInfluences];
        });
        return hand;
      }),
    [scene],
  );
  const leftGroup = useRef<Group>(null);
  const rightGroup = useRef<Group>(null);
  const desk = room.desk ?? room.focus;

  useFrame(({ camera }) => {
    const { time } = director;
    const seated = smooth(time, 6.35, 7.25);
    const away = (side: number): Pose => ({
      place: AWAY.clone()
        .multiply(new Vector3(-side, 1, -1))
        .applyQuaternion(camera.quaternion)
        .add(camera.position),
      turn: camera.quaternion
        .clone()
        .multiply(
          new Quaternion().setFromEuler(
            new Euler(-0.5, -Math.PI / 2, 0, "YXZ"),
          ),
        ),
    });
    const resting = (side: number): Pose => ({
      place: new Vector3(
        desk.x + (side > 0 ? 0.125 : 0.115),
        desk.y + 0.011,
        desk.z + side * 0.2,
      ),
      turn: new Quaternion().setFromAxisAngle(
        new Vector3(0, 1, 0),
        side > 0 ? -0.3 : 0.34,
      ),
    });
    const put = (group: Group | null, from: Pose, to: Pose, share: number) => {
      if (!group) return;
      group.position.lerpVectors(from.place, to.place, share);
      group.quaternion.slerpQuaternions(from.turn, to.turn, share);
    };
    const reach = reachAt(time);
    if (time < 4) {
      const turn = room.lever.getWorldQuaternion(new Quaternion());
      const bar = room.lever.localToWorld(new Vector3(-0.07, 0, -0.062));
      const grip = turn.multiply(AT_DOOR);
      put(
        leftGroup.current,
        away(1),
        { place: PALM.clone().applyQuaternion(grip).add(bar), turn: grip },
        reach,
      );
      put(rightGroup.current, away(-1), away(-1), 0);
    } else {
      put(leftGroup.current, away(1), resting(1), seated);
      put(rightGroup.current, away(-1), resting(-1), seated);
    }
    const shown = reach > 0.01 || seated > 0.01;
    for (const { current } of [leftGroup, rightGroup])
      if (current) current.visible = shown;
    if (rightGroup.current && !seated) rightGroup.current.visible = false;
    bend(left, smooth(time, 0.8, 1.24) * (1 - smooth(time, 1.95, 2.3)));
    bend(right, 0);
  });

  return (
    <>
      <group ref={leftGroup}>
        <primitive object={left} dispose={null} />
      </group>
      <group ref={rightGroup} scale={[1, 1, -1]}>
        <primitive object={right} dispose={null} />
      </group>
      <group position={[desk.x, desk.y - 0.021, desk.z]}>
        <group rotation-y={-0.06}>
          <mesh position={[0, 0.008, 0]}>
            <Rounded args={[0.223, 0.016, 0.157, 2, 0.006]} />
            <meshStandardMaterial color="#3f6f6a" roughness={0.6} />
          </mesh>
          <mesh position={[0, 0.0166, 0.05]}>
            <boxGeometry args={[0.2225, 0.0006, 0.006]} />
            <meshStandardMaterial color="#d9b277" roughness={0.5} />
          </mesh>
        </group>
      </group>
    </>
  );
}

function bend(hand: Object3D, share: number) {
  hand.traverse((node) => {
    if (node instanceof Mesh && node.morphTargetInfluences)
      node.morphTargetInfluences[0] = share;
  });
}
