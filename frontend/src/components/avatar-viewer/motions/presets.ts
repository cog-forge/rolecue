import type { CueEmotion } from "./vocabulary";

/** VRM preset expressions the director smooths (the upper-face routing while speaking is in the director). */
export type PresetEmotion = "happy" | "relaxed" | "sad" | "angry" | "surprised";

// Shared by the live room and its static preview.
export const INTERVIEW_REST = { happy: 0.15, relaxed: 0.1 } as const;

export type EmotionPreset = {
  /** VRM preset expression weights. */
  readonly expressions: Partial<Record<PresetEmotion, number>>;
  /** ARKit-named accent channels (brow, cheek, nose) added lightly; never mouth, jaw or eyes. */
  readonly accents: Readonly<Record<string, number>>;
};

/**
 * How each vocabulary emotion looks. Weights are deliberately small: the interviewer is composed, and
 * lip-sync keeps the mouth. `thinking` lowers the brows a little and relaxes; `curious` lifts them.
 */
export const EMOTION_PRESETS: Readonly<Record<CueEmotion, EmotionPreset>> = {
  neutral: { expressions: { relaxed: 0.12 }, accents: {} },
  friendly: {
    expressions: { happy: 0.45 },
    accents: { cheekSquintLeft: 0.15, cheekSquintRight: 0.15 },
  },
  curious: {
    expressions: { surprised: 0.12 },
    accents: {
      browInnerUp: 0.35,
      browOuterUpLeft: 0.25,
      browOuterUpRight: 0.25,
    },
  },
  encouraging: {
    expressions: { happy: 0.55, relaxed: 0.15 },
    accents: {
      browInnerUp: 0.15,
      cheekSquintLeft: 0.2,
      cheekSquintRight: 0.2,
    },
  },
  thinking: {
    expressions: { relaxed: 0.2 },
    accents: { browDownLeft: 0.3, browDownRight: 0.3, browInnerUp: 0.1 },
  },
};

/**
 * The same emotions on somebody who listens. A face that is not talking has to move more to be read
 * at the other side of a desk; while speaking the mouth carries it and EMOTION_PRESETS stay small.
 */
export const LISTENING_PRESETS: Readonly<Record<CueEmotion, EmotionPreset>> = {
  ...EMOTION_PRESETS,
  friendly: {
    expressions: { happy: 0.95 },
    accents: { cheekSquintLeft: 0.3, cheekSquintRight: 0.3 },
  },
  curious: {
    expressions: { surprised: 0.2 },
    accents: {
      browInnerUp: 0.85,
      browOuterUpLeft: 0.7,
      browOuterUpRight: 0.45,
    },
  },
  encouraging: {
    expressions: { happy: 0.75, relaxed: 0.25 },
    accents: {
      browInnerUp: 0.5,
      cheekSquintLeft: 0.25,
      cheekSquintRight: 0.25,
    },
  },
};
