import { seatPosture } from "./seating";
import type { VRM } from "@pixiv/three-vrm";
import type { VRMAnimation } from "@pixiv/three-vrm-animation";
import {
  CubicInterpolant,
  SkinnedMesh,
  LinearInterpolant,
  MathUtils,
  Quaternion,
  QuaternionLinearInterpolant,
  Vector3,
} from "three";
import type { Contacts } from "../rooms/anchors";
import { parseVrma } from "./motion-library";
import { position, reach, rightArm } from "./limb-ik";

export const phases = [
  [0, "Mở cửa"],
  [120, "Bước đi"],
  [148, "Dừng lại"],
  [208, "Xoay người"],
  [230, "Vẫy chào"],
  [320, "Ngồi xuống"],
  [433, "Ngồi phỏng vấn"],
] as const;
const fps = 30;
// Chair-local dimensions in metres at the reference rig scale.
export const armrest = { side: 0.285, height: 0.228, front: 0.27 };
export const seatedAt = 433 / fps;
export async function loadEntrance(signal: AbortSignal) {
  const response = await fetch("/motions/entrance.vrma", {
    credentials: "omit",
    signal,
  });
  if (!response.ok) throw new Error("Entrance unavailable");
  const data = await response.arrayBuffer();
  if (data.byteLength > 256 * 1024) throw new Error("Entrance exceeds budget");
  const clip = await parseVrma(data);
  if (!clip.humanoidTracks.translation.has("hips") || clip.duration <= seatedAt)
    throw new Error("Incomplete entrance");
  return clip;
}

// Frame ranges in the baked 30 Hz take. Capture each stance from the target
// skeleton, not the source actor. Anchors are independent of playback FPS.
const stances = {
  left: [
    [13, 36],
    [52, 55],
    [155, 175],
    [201, 208],
    [233, Infinity],
  ],
  right: [
    [0, 16],
    [40, 53],
    [174, 218],
    [236, Infinity],
  ],
};
const ease = MathUtils.smoothstep;
export function doorAngle(t: number) {
  // Let the latch clear before the leaf moves. The closer engages only
  // after the trailing hand clears the door at frame 108.
  return 1.54 * ease(t, 0.62, 1.95) * (1 - ease(t, 3.7, 5.93));
}
export function leverAngle(t: number) {
  return 0.38 * ease(t, 0.48, 0.64) * (1 - ease(t, 0.99, 1.32));
}
export const hinge = new Vector3(-0.49, 0, 0.81);
export function handleAt(t: number, room?: Contacts) {
  const angle = doorAngle(t);
  const grip = room
    ? room.handle
        .clone()
        .applyAxisAngle(new Vector3(0, 0, 1), leverAngle(t))
        .add(room.spindle)
    : new Vector3(0.755, 0.945, -0.058);
  return grip
    .applyAxisAngle(new Vector3(0, 1, 0), angle)
    .add(room?.hinge ?? hinge);
}

// Compression removes different keys from each bone. Reconstruct the 30 Hz
// take before filtering so long holds do not pull neighbouring gestures out
// of time. A symmetric kernel has no phase delay at the door or chair.
function smoothTrack(
  source: LinearInterpolant | QuaternionLinearInterpolant,
  size: 3 | 4,
  duration: number,
) {
  const count = Math.round(duration * fps) + 1;
  if (!Number.isFinite(count) || count < 2 || count > 60 * fps)
    throw new Error("Invalid entrance duration");
  const times = new Float32Array(count);
  const samples = new Float32Array(count * size);
  for (let i = 0; i < count; i++) {
    times[i] = i / fps;
    const sample = source.evaluate(times[i]);
    const offset = i * size;
    // q and -q describe the same rotation. Keep consecutive samples in
    // one hemisphere before interpolating components and normalizing.
    let dot = 0;
    if (size === 4 && i > 0) {
      for (let j = 0; j < 4; j++) dot += samples[offset - 4 + j] * sample[j];
    }
    for (let j = 0; j < size; j++)
      samples[offset + j] = dot < 0 ? -sample[j] : sample[j];
  }
  const values = samples.slice();
  for (let i = 0; i < values.length - 2 * size; i++) {
    const previous = samples[i - size] ?? samples[i];
    const earlier = samples[i - 2 * size] ?? previous;
    values[i] =
      (earlier +
        4 * previous +
        6 * samples[i] +
        4 * samples[i + size] +
        samples[i + 2 * size]) /
      16;
  }
  return new CubicInterpolant(times, values, size);
}

export function entrancePlayer(vrm: VRM, clip: VRMAnimation, room?: Contacts) {
  const rig = vrm.humanoid;
  const saved = rig.getNormalizedPose();
  const hips = rig.getNormalizedBoneNode("hips")!;
  const scale = hips.position.y / clip.restHipsPosition.y;
  const translations = clip.humanoidTracks.translation.get("hips")!;
  const root = smoothTrack(
    new LinearInterpolant(translations.times, translations.values, 3),
    3,
    clip.duration,
  );
  const rotations = Array.from(
    clip.humanoidTracks.rotation,
    ([name, track]) => ({
      node: rig.getNormalizedBoneNode(name),
      curve: smoothTrack(
        new QuaternionLinearInterpolant(track.times, track.values, 4),
        4,
        clip.duration,
      ),
    }),
  );
  // Skin bounds are cached at the origin by Three. The pelvis travels several
  // metres, so those bounds no longer describe the posed character.
  const culled: SkinnedMesh[] = [];
  vrm.scene.traverse((node) => {
    if (node instanceof SkinnedMesh && node.frustumCulled) {
      culled.push(node);
      node.frustumCulled = false;
    }
  });
  const arm = rightArm(vrm);
  // Warp travel between fixed interaction points, before extracting foot
  // locks. A taller rig must not move the chair or scale the door.
  const seatRoot = new Vector3().fromArray(root.evaluate(seatedAt));
  const seatOffset = room?.seat
    .clone()
    .add(new Vector3(0, 0.102 * scale, 0))
    .addScaledVector(seatRoot, -scale);

  // In world space, interpolate between the two fixed contacts. Only stance
  // width and lift follow the rig scale when the room defines travel distance.
  const unit = room ? 1 : scale;
  const entryX = room ? room.hinge.x + room.spindle.x * 0.53 : -0.055 * unit;
  const entryZ = (room?.hinge.z ?? hinge.z * unit) - 0.02 * unit;
  const stride = ((room?.seat.z ?? 4.483 * unit) - 0.48 * unit - entryZ) / 5;
  function lane(frame: number) {
    return MathUtils.lerp(
      entryX,
      0.05 * unit + (seatOffset?.x ?? 0),
      ease(frame, 90, 165),
    );
  }
  // Right, left, right ... A two-frame double support separates swings.
  function footprint(index: number) {
    const frame = 70 + 17 * index;
    return new Vector3(
      lane(frame) + (index % 2 ? 1 : -1) * 0.085 * scale,
      0,
      entryZ + stride * index,
    );
  }
  function travel(frame: number) {
    const phase = (frame - 70) / 17;
    const side = Math.sin(Math.PI * phase);
    const x = lane(frame) - 0.021 * scale * side;
    const z = entryZ + (phase - 0.5) * stride;
    const y = (0.879 + 0.039 * side * side) * scale;
    hips.position.lerp(
      new Vector3(x, y, z),
      ease(frame, 44, 70) * (1 - ease(frame, 157, 190)),
    );
  }
  function sample(t: number) {
    hips.position.fromArray(root.evaluate(t)).multiplyScalar(scale);
    if (room && seatOffset) {
      const frame = t * fps;
      // Match the moving latch, not the pivot. Settle into the reach with
      // the legs when a taller avatar has to grip below its usual height.
      const doorOffset = handleAt(t, room).addScaledVector(handleAt(t), -scale);
      doorOffset.y = Math.min(0, doorOffset.y) * (1 - ease(frame, 38, 58));
      const approach = room.spawn.clone().lerp(doorOffset, ease(frame, 0, 16));
      const travel = ease(frame, 60, 192);
      approach.x += (seatOffset.x - approach.x) * travel;
      approach.z += (seatOffset.z - approach.z) * travel;
      approach.y += seatOffset.y * ease(frame, 354, 385);
      hips.position.add(approach);
    }
    if (t * fps > 44 && t * fps < 190) travel(t * fps);
    for (const { node, curve } of rotations)
      node?.quaternion.fromArray(curve.evaluate(t)).normalize();
  }
  const legs = (["left", "right"] as const).map((side) => {
    const thigh = rig.getNormalizedBoneNode(`${side}UpperLeg`)!;
    const shin = rig.getNormalizedBoneNode(`${side}LowerLeg`)!;
    const foot = rig.getNormalizedBoneNode(`${side}Foot`)!;
    const ankle = Math.max(0.055 * scale, position(foot).y);
    const length = shin.position.length() + foot.position.length();
    const anchors = stances[side].map(([start, end]) => {
      sample((end === Infinity ? 327 : (start + end) / 2) / fps);
      const point = position(foot);
      point.y = ankle;
      return {
        start,
        end,
        point,
        rotation: foot.getWorldQuaternion(new Quaternion()),
      };
    });
    const left = side === "left";
    const first = anchors[1];
    const last = anchors[2];
    // The first left step clears the swinging leaf before entering the lane.
    if (left) {
      first.point.set(0.3 * unit, ankle, entryZ - 0.5 * unit);
      first.end = 72;
      first.rotation.identity();
      last.point.copy(footprint(5)).setY(ankle);
      last.rotation.identity();
    }
    const steps = left ? [anchors[0], first] : [first];
    for (let i = left ? 1 : 0; i < 5; i += 2) {
      const start = 70 + i * 17;
      steps.push({
        start,
        end: start + 19,
        point: footprint(i).setY(ankle),
        rotation: new Quaternion(),
      });
    }
    steps.push(last);
    if (left) steps.push(anchors[3]);
    rig.setNormalizedPose(saved);
    const upper = rig.getNormalizedBoneNode(`${side}UpperArm`)!;
    const elbow = rig.getNormalizedBoneNode(`${side}LowerArm`)!;
    const hand = rig.getNormalizedBoneNode(`${side}Hand`)!;
    return {
      thigh,
      shin,
      foot,
      ankle,
      length,
      anchors,
      steps,
      upper,
      elbow,
      hand,
    };
  });
  sample(seatedAt);
  const chair =
    room?.seat.clone() ?? position(hips).add(new Vector3(0, -0.102 * scale, 0));
  rig.setNormalizedPose(saved);
  const up = new Vector3(0, 1, 0);
  const waveRotation = new Quaternion();
  function update(seconds: number, wave?: { wave: number; blend: number }) {
    const t =
      seconds < clip.duration
        ? Math.max(0, seconds)
        : seatedAt + ((seconds - seatedAt) % (clip.duration - seatedAt));
    const frame = t * fps;
    sample(t);
    // Keep the standing root fixed and blend before solving planted feet.
    if (wave && wave.blend > 0) {
      for (const { node, curve } of rotations) {
        node?.quaternion.slerp(
          waveRotation.fromArray(curve.evaluate(wave.wave)).normalize(),
          wave.blend,
        );
      }
    }
    // Prevent over-extension by lowering the pelvis just enough for both legs.
    let drop = 0;
    const targets = legs.map(
      ({ foot, ankle, anchors, steps, thigh, length }) => {
        const point = position(foot);
        const rotation = foot.getWorldQuaternion(new Quaternion());
        const anchor = anchors.find(
          (a) => frame >= a.start - 4 && frame <= a.end + 4,
        );
        const next = steps.findIndex((step) => frame <= step.start);
        if (next > 0) {
          const a = steps[next - 1],
            b = steps[next];
          const u = MathUtils.clamp((frame - a.end) / (b.start - a.end), 0, 1);
          const arc = Math.sin(Math.PI * u) ** 2;
          point.lerpVectors(a.point, b.point, ease(u, 0, 1));
          // Roll the trailing shoe over its toe before lifting it clear.
          const roll =
            a === anchors[0]
              ? 0
              : ease(frame, a.end - 4, a.end + 2) * (1 - ease(u, 0, 0.65));
          point.y += scale * (0.074 * arc + 0.071 * roll);
          point.z += scale * 0.043 * roll;
          rotation.slerpQuaternions(a.rotation, b.rotation, ease(u, 0, 1));
          rotation.premultiply(
            new Quaternion().setFromAxisAngle(
              new Vector3(1, 0, 0),
              0.49 * roll + arc * (0.09 + 0.22 * Math.sin(2 * Math.PI * u)),
            ),
          );
        } else if (anchor) {
          const weight =
            ease(frame, anchor.start - 4, anchor.start) *
            (Number.isFinite(anchor.end)
              ? 1 - ease(frame, anchor.end, anchor.end + 4)
              : 1);
          point.lerp(anchor.point, weight);
          rotation.slerp(anchor.rotation, weight);
        }
        point.y = Math.max(ankle, point.y);
        const relative = position(thigh).sub(point);
        const vertical = Math.sqrt(
          Math.max(
            0,
            (length - 0.001) ** 2 - relative.x ** 2 - relative.z ** 2,
          ),
        );
        drop = Math.max(drop, relative.y - vertical);
        return { point, rotation };
      },
    );
    hips.position.y -= Math.min(drop, 0.09 * scale);
    seatPosture(vrm, frame);
    const forward = new Vector3(0, 0, 1).applyAxisAngle(
      up,
      (Math.PI / 2) * ease(frame, 208, 236),
    );
    legs.forEach(({ thigh, shin, foot }, i) => {
      const { point, rotation } = targets[i];
      const knee = forward.clone();
      knee.z += (i ? 1 : -1) * 0.255 * ease(frame, 355, 386);
      reach(thigh, shin, foot, point, knee);
      foot.quaternion.copy(
        shin.getWorldQuaternion(new Quaternion()).invert().multiply(rotation),
      );
    });
    // Reach over the pads on the way down, then settle both palms.
    const rest = ease(frame, 355, 375);
    if (rest > 0) {
      const settle = ease(frame, 371, 387);
      legs.forEach(({ upper, elbow, hand }, i) => {
        const side = i ? 1 : -1;
        const pad = new Vector3(
          armrest.front - 0.09 + 0.1 * (1 - settle),
          armrest.height + 0.029 + 0.095 * (1 - settle),
          side * armrest.side,
        )
          .multiplyScalar(scale)
          .add(chair);
        if (room)
          pad
            .copy(room.arms[i])
            .add(
              new Vector3(
                0.1 * (1 - settle),
                0.029 * scale + 0.095 * (1 - settle),
                0,
              ),
            );
        const pole = position(elbow)
          .sub(position(upper))
          .normalize()
          .lerp(new Vector3(-1, -1, side * 0.38), rest);
        reach(upper, elbow, hand, position(hand).lerp(pad, rest), pole);
        const palm = new Quaternion().setFromAxisAngle(up, i ? Math.PI : 0);
        hand.quaternion.slerp(
          elbow.getWorldQuaternion(new Quaternion()).invert().multiply(palm),
          rest,
        );
      });
    }
    const grip = ease(t, 0.28, 0.54) * (1 - ease(t, 1.24, 1.56));
    if (grip > 0)
      arm?.solve(handleAt(t, room).multiplyScalar(room ? 1 : scale), grip);
    return t;
  }
  return {
    update,
    scale,
    chair,
    dispose() {
      for (const node of culled) node.frustumCulled = true;
      rig.setNormalizedPose(saved);
      vrm.update(0);
    },
  };
}
