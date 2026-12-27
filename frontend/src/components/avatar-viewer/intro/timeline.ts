import { MathUtils } from "three";

const smooth = MathUtils.smoothstep;

/** Seconds. The Candidate walks in, and from `seatedTime` on they only settle. */
export const duration = 8.4;
export const seatedTime = 7.5;
/** The interviewer looks up from the notebook when the door opens. */
export const noticedTime = 2.05;
export const storyboard = [
  [0.4, "Trước cửa"],
  [1.45, "Tay nắm"],
  [2.5, "Mở cửa"],
  [3.7, "Bước vào"],
  [5.2, "Đến bàn"],
  [6.6, "Ngồi xuống"],
  [duration, "Đối diện"],
] as const;

/** The leaf swings into the room, away from the Candidate, and a closer pulls it shut behind them. */
export const doorAngle = (time: number) =>
  -1.5 * smooth(time, 1.55, 2.75) * (1 - smooth(time, 4.1, 5.7));
export const leverAngle = (time: number) =>
  0.52 * smooth(time, 1.22, 1.5) * (1 - smooth(time, 1.9, 2.2));

/** How far the left hand has gone to the handle, 0 to 1. */
export const reachAt = (time: number) =>
  smooth(time, 0.55, 1.2) * (1 - smooth(time, 2.0, 2.55));

export type Sound =
  "lever" | "swing" | "shut" | "step" | "carpet" | "chair" | "fabric" | "paper";
type Cue = readonly [number, Sound];
const cues: Cue[] = [
  [0.12, "step"],
  [0.68, "step"],
  [1.24, "lever"],
  [1.6, "swing"],
  [2.45, "step"],
  [2.98, "step"],
  [3.48, "carpet"],
  [3.97, "carpet"],
  [4.4, "swing"],
  [4.47, "carpet"],
  [4.99, "carpet"],
  [5.62, "shut"],
  [5.6, "carpet"],
  [6.25, "fabric"],
  [6.72, "chair"],
  [7.35, "paper"],
];

export const cuesBetween = (before: number, now: number) =>
  cues.filter(([at]) => before < at && at <= now).map(([, sound]) => sound);
