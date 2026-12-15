import type { ListenEvent } from "./listen-transport";

/** Voice interruption of the interviewer (KAN-419, spec/SPEC-KAN-419-voice-live.md). Voice Live only hears;
 * these fixed rules decide, so a cough, a "yeah" or the interviewer's own echo never becomes a command. */
export type Interruption = "echo" | "filler" | "repeat" | "ask";

const DUCK_LEVEL = 0.2;
const HOLD_AFTER_MS = 600;
const CONTINUE_AFTER_MS = 3_000;
const ECHO_MIN_WORDS = 3;
const ECHO_SHARE = 0.6;

const FILLERS = new Set([
  "yeah",
  "yes",
  "ok",
  "okay",
  "uh",
  "um",
  "mm",
  "right",
  "sure",
  "sorry",
  "hmm",
]);
const REPEAT_PHRASES = [
  "repeat",
  "say that again",
  "say it again",
  "pardon",
  "come again",
  "didn't catch",
  "didn't hear",
  "one more time",
];

function words(text: string) {
  return (
    text
      .toLowerCase()
      .replace(/’/g, "'")
      .match(/[a-z0-9']+/g) ?? []
  );
}

/** How many of `heard`, in order, also appear in order in `spoken` (a greedy subsequence). */
function inOrder(heard: string[], spoken: string[]) {
  let at = 0;
  let matched = 0;
  for (const word of heard) {
    const found = spoken.indexOf(word, at);
    if (found === -1) continue;
    matched++;
    at = found + 1;
  }
  return matched;
}

export function classifyInterruption(
  transcript: string,
  playingText: string,
): Interruption {
  const heard = words(transcript);
  if (
    heard.length >= ECHO_MIN_WORDS &&
    inOrder(heard, words(playingText)) >= heard.length * ECHO_SHARE
  )
    return "echo";
  // Before the filler rule: "Pardon?" is one word and still a clear request.
  const phrase = ` ${heard.join(" ")} `;
  if (REPEAT_PHRASES.some((p) => phrase.includes(` ${p} `))) return "repeat";
  if (heard.filter((word) => !FILLERS.has(word)).length < 2) return "filler";
  return "ask";
}

export interface BargeInDeps {
  playback: {
    duck(level: number): void;
    hold(): void;
    unhold(): void;
    stop(): void;
  };
  onRepeat(): void;
  onAsk(text: string): void;
  playingText(): string;
}

/** Turns listener events into playback actions and at most one command per interruption. */
export function createBargeIn({
  playback,
  onRepeat,
  onAsk,
  playingText,
}: BargeInDeps) {
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let continueTimer: ReturnType<typeof setTimeout> | null = null;
  let held = false;

  function clearTimers() {
    if (holdTimer) clearTimeout(holdTimer);
    if (continueTimer) clearTimeout(continueTimer);
    holdTimer = continueTimer = null;
  }
  function carryOn() {
    clearTimers();
    if (held) playback.unhold();
    held = false;
    playback.duck(1);
  }

  return {
    handle(event: ListenEvent) {
      switch (event.type) {
        case "speech.started":
          clearTimers();
          playback.duck(DUCK_LEVEL);
          holdTimer = setTimeout(() => {
            holdTimer = null;
            held = true;
            playback.hold();
          }, HOLD_AFTER_MS);
          return;
        case "speech.stopped":
          if (holdTimer) {
            // A short sound: not an interruption.
            clearTimers();
            playback.duck(1);
          } else if (held) {
            continueTimer = setTimeout(carryOn, CONTINUE_AFTER_MS);
          }
          return;
        case "transcript": {
          const kind = classifyInterruption(event.text, playingText());
          if (kind === "echo" || kind === "filler") {
            carryOn();
            return;
          }
          // The reply replaces the old audio: it never plays again.
          clearTimers();
          held = false;
          playback.stop();
          if (kind === "repeat") onRepeat();
          else onAsk(event.text);
          return;
        }
      }
    },
    reset() {
      clearTimers();
      held = false;
    },
  };
}
