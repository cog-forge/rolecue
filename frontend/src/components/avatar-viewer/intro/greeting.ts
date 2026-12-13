import type { VRM } from "@pixiv/three-vrm";
import { MathUtils } from "three";
import { oculusVisemes, visemeExpression } from "../lipsync/azure";
import { createVisemeTrack } from "../lipsync/timeline-drivers";

export type Line = "hello" | "welcome";
function track(keys: [number, number][]) {
  return createVisemeTrack(keys.map(([offset_ms, id]) => ({ offset_ms, id })));
}
// Hand-timed en-US viseme IDs for the shipped MP3s. Offsets are relative
// to audio playback, including the pause between the two seated phrases.
export const greetings = {
  hello: track([
    [0, 12],
    [45, 4],
    [125, 14],
    [205, 8],
    [365, 7],
    [505, 0],
  ]),
  welcome: track([
    [0, 6],
    [85, 19],
    [140, 15],
    [235, 19],
    [340, 11],
    [485, 6],
    [575, 15],
    [735, 19],
    [810, 7],
    [920, 21],
    [1000, 6],
    [1140, 19],
    [1200, 16],
    [1290, 7],
    [1610, 0],
    [1840, 14],
    [1910, 4],
    [2050, 19],
    [2110, 15],
    [2240, 20],
    [2300, 4],
    [2390, 19],
    [2460, 15],
    [2600, 19],
    [2670, 2],
    [2800, 13],
    [2890, 6],
    [2990, 19],
    [3080, 0],
  ]),
};
export type SpeechFrame = { line: Line; ms: number; amplitude: number };
const channels = oculusVisemes.map(visemeExpression);
export function applyGreeting(model: VRM, speech?: SpeechFrame) {
  const manager = model.expressionManager;
  if (!manager) return;
  const detailed =
    manager.getExpression("viseme_aa") && manager.getExpression("viseme_O");
  const sample = speech && detailed ? greetings[speech.line](speech.ms) : {};
  let strength = 0;
  if (detailed) {
    for (const name of channels) {
      const value = sample[name] ?? 0;
      manager.setValue(name, value);
      strength = Math.max(strength, value);
    }
  } else {
    strength = speech?.amplitude ?? 0;
    manager.setValue("aa", strength);
  }
  // The scene sets the baseline smile before every sample. Ease it back
  // for articulation, especially when the lips meet on "meet".
  if (strength)
    manager.setValue(
      "happy",
      (manager.getValue("happy") ?? 0) *
        (1 - MathUtils.smoothstep(strength, 0, 0.94)),
    );
}

const blinks = [1.82, 5.89, 9.76, 13.62];
const seatedBlinks = [2.56, 6.31, 11.68, 15.04, 19.74];
export function blinkAt(motion: number) {
  const seated = motion >= 15;
  const t = seated ? (motion - 15) % 23 : motion;
  return (seated ? seatedBlinks : blinks).reduce((peak, at) => {
    const delta = t - at;
    return Math.max(
      peak,
      1 - MathUtils.smoothstep(Math.abs(delta), 0, delta < 0 ? 0.065 : 0.115),
    );
  }, 0);
}
