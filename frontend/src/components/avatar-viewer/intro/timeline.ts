import { MathUtils } from "three";
import { seatedAt } from "../motions/entrance";

export const duration = 16;
export const seatedTime = 15.1;
export const helloTime = 9.85;
export const welcomeTime = duration + 0.25;
export const storyboard = [
  [1.4, "Mặt bàn"],
  [3.2, "Mở cửa"],
  [6.4, "Bước vào"],
  [10.1, "Chào hỏi"],
  [12.3, "Kéo ghế"],
  [13.3, "Hạ người"],
  [16, "Đối diện"],
] as const;

// Keep the latch and the gait at their captured speed. Recover the lead-in
// gradually through the wave and sit, with unit slope at both endpoints.
export function motionTime(time: number) {
  const lead = 1.55;
  // Play the actual descent at native speed to avoid a sudden camera drop.
  const wave = 0.72;
  return (
    Math.max(0, time - lead) +
    wave * MathUtils.smoothstep(time, 9.6, 12.5) +
    (seatedAt + lead - seatedTime - wave) *
      MathUtils.smoothstep(time, 13.7, seatedTime)
  );
}

export function chairOffset(motion: number) {
  return 0.085 * (1 - MathUtils.smoothstep(motion, 11.15, 11.95));
}

export type Sound =
  | "lever"
  | "swing"
  | "shut"
  | "left"
  | "right"
  | "fabric"
  | "chair"
  | "paper"
  | "pen"
  | "hello"
  | "welcome";
type Cue = readonly [number, Sound];
// Foot contacts in the 30 Hz take, including the planted feet during the turn.
const contacts: Cue[] = [
  [13, "left"],
  [40, "right"],
  [52, "left"],
  [70, "right"],
  [87, "left"],
  [104, "right"],
  [121, "left"],
  [138, "right"],
  [155, "left"],
  [174, "right"],
  [201, "left"],
  [233, "left"],
  [236, "right"],
];
const motionCues: Cue[] = [
  [0.48, "lever"],
  [0.64, "swing"],
  [3.7, "swing"],
  [5.91, "shut"],
  ...contacts.map(([f, s]): Cue => [f / 30, s]),
  [6.93, "fabric"],
  [10.7, "fabric"],
  [11.15, "chair"],
  [12.45, "fabric"],
  [13.2, "paper"],
];
const speech: Cue[] = [
  [helloTime, "hello"],
  [welcomeTime, "welcome"],
];
const notes: Cue[] = [
  [7.1, "paper"],
  [7.97, "paper"],
  [8.8, "pen"],
  [10.8, "pen"],
  [12.98, "paper"],
];

export function cuesBetween(before: number, now: number, writing = false) {
  const crossed = (list: Cue[], a: number, b: number) =>
    list.filter(([t]) => a < t && t <= b).map(([, s]) => s);
  if (writing) return crossed(notes, before, now);
  return [
    ...crossed(motionCues, motionTime(before), motionTime(now)),
    ...crossed(speech, before, now),
  ];
}
