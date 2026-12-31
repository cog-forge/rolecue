export const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), high);

/** Moves `value` towards `goal`: half of the way in `half` seconds, however fast frames come. */
export const approach = (
  value: number,
  goal: number,
  half: number,
  dt: number,
) => goal + (value - goal) * 2 ** (-dt / half);

/** Something with weight: it starts softly, stops softly and never swings past its goal. */
export class Spring {
  private speed = 0;
  constructor(public value: number) {}

  /** `pace` is how fast it follows. It is there after about 5 / pace seconds. */
  follow(goal: number, pace: number, dt: number) {
    const away = this.value - goal;
    const pull = this.speed + away * pace;
    const fade = Math.exp(-pace * dt);
    this.value = goal + (away + pull * dt) * fade;
    this.speed = (this.speed - pull * pace * dt) * fade;
    return this.value;
  }
}

/**
 * Two springs, one behind the other. One alone pulls hardest at the very first frame, which reads as a
 * twitch; with two the force builds up as well, as in an arm.
 */
export class Soft {
  private readonly first: Spring;
  private readonly then: Spring;
  constructor(value: number) {
    this.first = new Spring(value);
    this.then = new Spring(value);
  }

  get value() {
    return this.then.value;
  }

  follow(goal: number, pace: number, dt: number) {
    const ahead = this.first.follow(goal, pace * 1.7, dt);
    return this.then.follow(ahead, pace * 1.7, dt);
  }
}

/** 0 to 1 the way a hand travels: it speeds up and slows down without a jerk. */
export function ease(t: number) {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/** 0 → 1 → 0 between two moments. */
export function pulse(time: number, start: number, end: number) {
  if (time <= start || time >= end) return 0;
  return Math.sin((Math.PI * (time - start)) / (end - start)) ** 2;
}

/** 0 → 1, a while of 1, then → 0. */
export const plateau = (
  time: number,
  start: number,
  end: number,
  rise: number,
  fall: number,
) => Math.min(ease((time - start) / rise), ease((end - time) / fall));

/** Slow wandering between -1 and 1 that never repeats in one session. */
export const drift = (time: number, seed: number) =>
  (Math.sin(time * 0.61 + seed * 1.7) +
    Math.sin(time * 1.07 + seed * 4.1) * 0.6 +
    Math.sin(time * 1.83 + seed * 7.3) * 0.35) /
  1.95;
