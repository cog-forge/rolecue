"use client";
import { useEffect, useRef, useState } from "react";

/** Silence before the interviewer speaks up. */
export const SILENCE_NUDGE_MS = 15_000;
/** Voice, in total, after which the Candidate has started answering: a cough or one "um" is less. */
export const SPOKEN_VOICE_MS = 1_000;

/**
 * Times the silence of a Candidate who has not started speaking on this question. It counts only while
 * `counting`, from zero each time, and any sound restarts it. `spoken` stays true for the life of the
 * caller once enough voice was heard, and from then on nothing fires.
 */
export function useSilenceNudge({
  counting,
  voice,
  onSilence,
}: {
  counting: boolean;
  voice: boolean;
  onSilence: () => void;
}): { spoken: boolean } {
  const [spoken, setSpoken] = useState(false);
  const heardMs = useRef(0);
  const fire = useRef(onSilence);
  useEffect(() => {
    fire.current = onSilence;
  });
  useEffect(() => {
    if (!counting || spoken) return;
    if (!voice) {
      const silence = setTimeout(() => fire.current(), SILENCE_NUDGE_MS);
      return () => clearTimeout(silence);
    }
    const since = Date.now();
    const enough = setTimeout(
      () => setSpoken(true),
      SPOKEN_VOICE_MS - heardMs.current,
    );
    return () => {
      clearTimeout(enough);
      heardMs.current += Date.now() - since;
    };
  }, [counting, voice, spoken]);
  return { spoken };
}
