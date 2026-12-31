import type { AvatarPerformance } from "../avatar-director";
import type { CueEmotion } from "../motions/vocabulary";

/**
 * When the interviewer smiles, 0 to 1. A friendly person smiles as they begin to ask, again as they
 * hand the floor over, when they agree, and lightly now and then in between.
 */
export function createWarmth(random: () => number = Math.random) {
  let was: AvatarPerformance["state"] = "idle";
  let time = 0;
  let until = 0;
  let much = 0;
  let next = 3;
  const smile = (seconds: number, strength: number) => {
    until = time + seconds;
    much = strength;
    next = until + 3 + random() * 4;
  };
  return (
    dt: number,
    state: AvatarPerformance["state"],
    feeling: CueEmotion | null,
  ) => {
    time += dt;
    if (state !== was) {
      if (state === "speaking") smile(1.8, 0.8);
      else if (was === "speaking" && state === "listening") smile(2.6, 1);
      was = state;
    }
    if (feeling === "friendly" || feeling === "encouraging") return 1;
    // Nobody grins while taking a note or weighing something.
    if (state === "processing" || feeling) return 0.15;
    if (time >= next) smile(1.6 + random() * 1.4, 0.45 + random() * 0.35);
    return time < until ? much : 0.12;
  };
}
