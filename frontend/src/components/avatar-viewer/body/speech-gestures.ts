import { normalize, sentenceSpans, unstressed } from "../lipsync/speech-motion";
import type { InterviewerTimelines } from "../lipsync/timelines";
import { normalizeCues } from "../motions/cue-timeline";
import type { PerformanceCue } from "../motions/vocabulary";
import type { GestureName } from "./gestures";
import { pulse } from "./maths";

export type GesturePlan = {
  /** Milliseconds of the audio at which a gesture begins. */
  gestures: { at: number; name: GestureName }[];
  /** Small strokes of the hands on the words that carry the meaning. */
  beats: { at: number; much: number }[];
  nods: number[];
};

/** Milliseconds. */
const BEAT_GAP = 480;
const GESTURE_GAP = 2900;
/** A hand starts to move a little before the word it belongs to. */
const LEAD = 180;

const ASKING: GestureName[] = ["offer", "open", "offerLeft"];
const TELLING: GestureName[] = ["explain", "open", "explainLeft", "settle"];
/** What the server asks for by name, as the body performs it. */
const NAMED: Partial<Record<string, GestureName>> = {
  explain_hand: "explain",
  lean_in: "lean",
  greet: "greet",
};

/**
 * Decides once for each line what the hands do, from its words and their times. A gesture the server
 * asked for wins over one planned here at the same moment.
 */
export function planGestures(
  words: InterviewerTimelines["words"],
  text: string,
  cues: readonly PerformanceCue[] = [],
  random: () => number = Math.random,
): GesturePlan {
  const plan: GesturePlan = { gestures: [], beats: [], nods: [] };
  for (const { kind, name, offset_ms: at } of normalizeCues(cues)) {
    if (kind !== "gesture") continue;
    if (name === "nod") plan.nods.push(at);
    const gesture = NAMED[name];
    if (gesture) plan.gestures.push({ at, name: gesture });
  }
  const asked = plan.gestures.map(({ at }) => at);
  let previous: GestureName | undefined;
  let last = Number.NEGATIVE_INFINITY;
  const add = (at: number, question: boolean) => {
    if (at - last < GESTURE_GAP) return;
    if (asked.some((other) => Math.abs(other - at) < GESTURE_GAP)) return;
    const choices = (question ? ASKING : TELLING).filter(
      (name) => name !== previous,
    );
    previous = choices[Math.floor(random() * choices.length)];
    last = at;
    plan.gestures.push({ at: Math.max(0, at - LEAD), name: previous });
  };
  for (const { first, last: end, question } of sentenceSpans(words, text)) {
    const from = words[first].offset_ms;
    const until = words[end].offset_ms + words[end].duration_ms;
    // A long sentence gets another one on the way, at the start of a word.
    for (let i = first; i <= end; i++)
      if (i === first ? until - from > 900 : until - words[i].offset_ms > 1800)
        add(words[i].offset_ms, question);
  }
  plan.gestures.sort((a, b) => a.at - b.at);
  let beat = Number.NEGATIVE_INFINITY;
  for (const { text: word, offset_ms: at, duration_ms: length } of words) {
    const token = normalize(word);
    if (!token || unstressed.has(token)) continue;
    if ((length < 260 && token.length < 6) || at - beat < BEAT_GAP) continue;
    beat = at;
    plan.beats.push({ at, much: Math.min(1, 0.55 + length / 1200) });
  }
  return plan;
}

/** How far the hands are in the stroke of a word, 0 to 1. */
export const beatAt = ({ beats }: GesturePlan, ms: number) =>
  beats.reduce(
    (sum, { at, much }) => sum + pulse(ms, at - 120, at + 300) * much,
    0,
  );
