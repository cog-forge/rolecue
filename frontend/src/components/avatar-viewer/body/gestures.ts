/**
 * One hand, as somebody at the table would describe it. Lengths are metres for an arm of average
 * length, angles are degrees. Both hands are described the same way: the figure mirrors them.
 */
export type HandPose = {
  /** From the middle of the body to the side. */
  out: number;
  /** Above the table. */
  up: number;
  /** From the edge of the table towards the Candidate. */
  ahead: number;
  /** Fingers from straight ahead (0) to across the body (90). */
  turn: number;
  /** Fingers down (-) or up (+). */
  tilt: number;
  /** Palm from down (0) over inwards (90) to up (180). */
  roll: number;
  /** Fingers from straight (0) to a fist (1). */
  curl: number;
  spread: number;
};
export type Hands = { left: HandPose; right: HandPose };
type Key = { at: number } & Partial<HandPose>;
type Gesture = {
  /** Seconds. */
  length: number;
  left?: Key[];
  right?: Key[];
  /** Degrees that the upper body turns and leans at most. */
  turn?: number;
  lean?: number;
};

const flat: HandPose = {
  out: 0.15,
  up: 0.03,
  ahead: 0.12,
  turn: 38,
  tilt: 0,
  roll: 14,
  curl: 0.3,
  spread: 0.2,
};

/** Where the hands wait. */
export const rests = {
  /** One hand over the other. */
  folded: {
    left: {
      ...flat,
      out: 0.085,
      up: 0.03,
      ahead: 0.1,
      turn: 66,
      curl: 0.34,
    },
    right: {
      ...flat,
      out: 0.07,
      up: 0.062,
      ahead: 0.125,
      turn: 58,
      tilt: -8,
      roll: 10,
      curl: 0.42,
    },
  },
  apart: {
    left: { ...flat, out: 0.17 },
    right: { ...flat, out: 0.16, turn: 32 },
  },
  /** Pen in hand over the notebook, which lies on the right. */
  writing: {
    left: { ...flat, out: 0.13, ahead: 0.12, turn: 56 },
    right: {
      ...flat,
      out: 0.29,
      up: 0.045,
      ahead: 0.1,
      turn: 20,
      roll: 48,
      curl: 0.62,
      spread: 0,
    },
  },
} satisfies Record<string, Hands>;
export type RestName = keyof typeof rests;

/** Palm up and open, towards the Candidate. */
const giving = { roll: 128, tilt: 12, curl: 0.2, spread: 0.5 };

export const gestures = {
  offer: {
    length: 2.5,
    turn: -3,
    lean: 1.5,
    right: [
      { at: 0.28, ...giving, out: 0.2, up: 0.11, ahead: 0.16, turn: 12 },
      { at: 0.6, ...giving, out: 0.23, up: 0.13, ahead: 0.22, turn: -6 },
      { at: 0.78, ...giving, out: 0.23, up: 0.11, ahead: 0.21, turn: -4 },
    ],
  },
  offerLeft: {
    length: 2.5,
    turn: 3,
    lean: 1.5,
    left: [
      { at: 0.28, ...giving, out: 0.2, up: 0.11, ahead: 0.16, turn: 12 },
      { at: 0.6, ...giving, out: 0.23, up: 0.13, ahead: 0.22, turn: -6 },
      { at: 0.78, ...giving, out: 0.23, up: 0.11, ahead: 0.21, turn: -4 },
    ],
  },
  open: {
    length: 2.8,
    lean: 2.5,
    left: [
      {
        at: 0.22,
        roll: 95,
        tilt: 10,
        curl: 0.24,
        spread: 0.45,
        out: 0.16,
        up: 0.13,
        ahead: 0.15,
        turn: 22,
      },
      {
        at: 0.6,
        roll: 112,
        tilt: 10,
        curl: 0.2,
        spread: 0.5,
        out: 0.24,
        up: 0.12,
        ahead: 0.18,
        turn: 4,
      },
      {
        at: 0.76,
        roll: 104,
        tilt: 6,
        curl: 0.24,
        spread: 0.45,
        out: 0.23,
        up: 0.09,
        ahead: 0.17,
        turn: 8,
      },
    ],
    right: [
      {
        at: 0.24,
        roll: 95,
        tilt: 10,
        curl: 0.24,
        spread: 0.45,
        out: 0.16,
        up: 0.135,
        ahead: 0.15,
        turn: 22,
      },
      {
        at: 0.62,
        roll: 112,
        tilt: 10,
        curl: 0.2,
        spread: 0.5,
        out: 0.24,
        up: 0.125,
        ahead: 0.185,
        turn: 4,
      },
      {
        at: 0.78,
        roll: 104,
        tilt: 6,
        curl: 0.24,
        spread: 0.45,
        out: 0.23,
        up: 0.09,
        ahead: 0.17,
        turn: 8,
      },
    ],
  },
  explain: {
    length: 2.6,
    turn: 2.5,
    right: [
      {
        at: 0.2,
        roll: 78,
        tilt: 16,
        curl: 0.36,
        spread: 0.3,
        out: 0.13,
        up: 0.14,
        ahead: 0.15,
        turn: 34,
      },
      {
        at: 0.5,
        roll: 88,
        tilt: 8,
        curl: 0.3,
        spread: 0.35,
        out: 0.17,
        up: 0.115,
        ahead: 0.19,
        turn: 20,
      },
      {
        at: 0.76,
        roll: 74,
        tilt: 10,
        curl: 0.34,
        spread: 0.3,
        out: 0.15,
        up: 0.1,
        ahead: 0.17,
        turn: 28,
      },
    ],
  },
  explainLeft: {
    length: 2.6,
    turn: -2.5,
    left: [
      {
        at: 0.2,
        roll: 78,
        tilt: 16,
        curl: 0.36,
        spread: 0.3,
        out: 0.13,
        up: 0.14,
        ahead: 0.15,
        turn: 34,
      },
      {
        at: 0.5,
        roll: 88,
        tilt: 8,
        curl: 0.3,
        spread: 0.35,
        out: 0.17,
        up: 0.115,
        ahead: 0.19,
        turn: 20,
      },
      {
        at: 0.76,
        roll: 74,
        tilt: 10,
        curl: 0.34,
        spread: 0.3,
        out: 0.15,
        up: 0.1,
        ahead: 0.17,
        turn: 28,
      },
    ],
  },
  /** The fingers let go of each other and find a new hold. */
  regrip: {
    length: 2.4,
    lean: 1,
    left: [
      { at: 0.32, out: 0.125, up: 0.052, turn: 50, roll: 34, curl: 0.16 },
      { at: 0.66, out: 0.1, up: 0.045, turn: 60, roll: 22, curl: 0.46 },
    ],
    right: [
      { at: 0.36, out: 0.12, up: 0.085, turn: 42, roll: 36, curl: 0.18 },
      { at: 0.7, out: 0.08, up: 0.075, turn: 54, roll: 18, curl: 0.5 },
    ],
  },
  /** The fingertips meet before the chest: somebody who listens with interest. */
  steeple: {
    length: 4.6,
    lean: 3,
    left: [
      {
        at: 0.24,
        out: 0.135,
        up: 0.13,
        ahead: 0.15,
        turn: 44,
        tilt: 20,
        roll: 72,
        curl: 0.22,
        spread: 0,
      },
      {
        at: 0.76,
        out: 0.13,
        up: 0.12,
        ahead: 0.15,
        turn: 44,
        tilt: 20,
        roll: 72,
        curl: 0.3,
        spread: 0,
      },
    ],
    right: [
      {
        at: 0.28,
        out: 0.135,
        up: 0.14,
        ahead: 0.165,
        turn: 42,
        tilt: 20,
        roll: 72,
        curl: 0.26,
        spread: 0,
      },
      {
        at: 0.76,
        out: 0.13,
        up: 0.13,
        ahead: 0.165,
        turn: 42,
        tilt: 20,
        roll: 72,
        curl: 0.34,
        spread: 0,
      },
    ],
  },
  /** Only a new way to sit. */
  settle: { length: 2.4, turn: 1.5, lean: -1.5 },
  /** Nearer to the Candidate, with the whole upper body. */
  lean: { length: 3.2, lean: 6.5 },
  /** The hand that says hello and goodbye. */
  greet: {
    length: 2,
    lean: 2,
    right: [
      {
        at: 0.24,
        roll: 62,
        tilt: 62,
        curl: 0.16,
        spread: 0.55,
        out: 0.21,
        up: 0.29,
        ahead: 0.08,
        turn: 4,
      },
      {
        at: 0.42,
        roll: 66,
        tilt: 66,
        curl: 0.14,
        spread: 0.55,
        out: 0.25,
        up: 0.3,
        ahead: 0.09,
        turn: -10,
      },
      {
        at: 0.58,
        roll: 62,
        tilt: 63,
        curl: 0.16,
        spread: 0.55,
        out: 0.2,
        up: 0.295,
        ahead: 0.085,
        turn: 8,
      },
    ],
  },
} satisfies Record<string, Gesture>;
export type GestureName = keyof typeof gestures;

const LENGTHS = Object.keys(flat) as (keyof HandPose)[];

export function between(a: HandPose, b: HandPose, share: number): HandPose {
  const mixed = { ...a };
  for (const key of LENGTHS) mixed[key] += (b[key] - a[key]) * share;
  return mixed;
}

/**
 * The speed through a waypoint, from the slopes before and after it. Where the hand turns back it is
 * zero, so nothing swings past a waypoint.
 */
const through = (before: number, after: number) =>
  before * after > 0 ? (2 * before * after) / (before + after) : 0;

/** A hand flows through its waypoints. It only starts and ends at rest. */
function handAt(keys: Key[], rest: HandPose, progress: number) {
  const path = [
    { at: 0, pose: rest },
    ...keys.map(({ at, ...change }) => ({ at, pose: { ...rest, ...change } })),
    { at: 1, pose: rest },
  ];
  const next = path.findIndex(({ at }, i) => i > 0 && progress < at);
  if (next < 0) return { ...rest };
  const a = path[next - 1];
  const b = path[next];
  const span = b.at - a.at;
  const t = (progress - a.at) / span;
  const mixed = { ...rest };
  for (const key of LENGTHS) {
    const slope = (from: number, to: number) =>
      (path[to].pose[key] - path[from].pose[key]) /
      (path[to].at - path[from].at);
    const at = (i: number) =>
      i === 0 || i === path.length - 1
        ? 0
        : through(slope(i - 1, i), slope(i, i + 1));
    mixed[key] =
      (2 * t ** 3 - 3 * t ** 2 + 1) * a.pose[key] +
      (t ** 3 - 2 * t ** 2 + t) * span * at(next - 1) +
      (-2 * t ** 3 + 3 * t ** 2) * b.pose[key] +
      (t ** 3 - t ** 2) * span * at(next);
  }
  return mixed;
}

/** Both hands at a moment of a gesture. It begins and ends exactly where the hands wait. */
export function handsAt(
  name: GestureName,
  rest: Hands,
  seconds: number,
  size = 1,
) {
  const { left, right, length }: Gesture = gestures[name];
  const progress = Math.min(1, Math.max(0, seconds / length));
  const moved = (keys: Key[] | undefined, at: HandPose) =>
    keys ? between(at, handAt(keys, at, progress), size) : at;
  return {
    left: moved(left, rest.left),
    right: moved(right, rest.right),
  };
}

/** How much the body takes part, 0 to 1 and back. */
export function bodyAt(name: GestureName, seconds: number) {
  const { turn = 0, lean = 0, length }: Gesture = gestures[name];
  const share = Math.sin(Math.PI * Math.min(1, Math.max(0, seconds / length)));
  return { turn: turn * share, lean: lean * share };
}
