"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { checkSpeech } from "../api/speech-check";

/** How long the speech test records. Long enough for a sentence, short enough to feel instant. */
export const SPEECH_TEST_MS = 4000;

export type SpeechTestState =
  | "idle"
  | "listening"
  | "checking"
  | "ok"
  | "no_speech"
  | "unavailable"
  | "error";

// The first type the browser can record, in the order the live interview prefers.
const recorderTypes = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
];

function recorderType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  return (
    recorderTypes.find((type) => MediaRecorder.isTypeSupported(type)) ?? null
  );
}

interface Run {
  recorder: MediaRecorder;
  timer: ReturnType<typeof setTimeout>;
  controller: AbortController;
  cancelled: boolean;
}

const subscribeNothing = () => () => {};

/**
 * Records about four seconds from the microphone stream the preflight already holds and sends them
 * to the speech-to-text engine the interview will use. It borrows the stream and never stops its
 * tracks. Leaving the page, dropping the stream or calling reset() stops the recorder and aborts
 * the request; nothing is reported after that.
 */
export function useSpeechTest(stream: MediaStream | null) {
  const [state, setState] = useState<SpeechTestState>("idle");
  const [text, setText] = useState<string | null>(null);
  const run = useRef<Run | null>(null);

  // The server render cannot know what the browser records, so it says no until the browser has spoken.
  const supported = useSyncExternalStore(
    subscribeNothing,
    () => recorderType() !== null,
    () => false,
  );

  const cancel = useCallback(() => {
    const current = run.current;
    if (!current) return;
    run.current = null;
    current.cancelled = true;
    clearTimeout(current.timer);
    current.controller.abort();
    if (current.recorder.state !== "inactive") current.recorder.stop();
  }, []);

  const start = useCallback(() => {
    const type = recorderType();
    if (!stream || !type || run.current) return;
    const recorder = new MediaRecorder(stream, { mimeType: type });
    const controller = new AbortController();
    const chunks: Blob[] = [];
    const current: Run = {
      recorder,
      controller,
      cancelled: false,
      timer: setTimeout(() => {
        if (recorder.state !== "inactive") recorder.stop();
      }, SPEECH_TEST_MS),
    };
    run.current = current;
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onerror = () => {
      if (current.cancelled) return;
      cancel();
      setState("error");
    };
    recorder.onstop = () => {
      if (current.cancelled) return;
      clearTimeout(current.timer);
      const audio = new Blob(chunks, { type: recorder.mimeType || type });
      if (audio.size === 0) {
        run.current = null;
        setState("no_speech");
        return;
      }
      setState("checking");
      checkSpeech(audio, controller.signal)
        .then((result) => {
          if (current.cancelled) return;
          run.current = null;
          setText(result.status === "ok" ? result.text : null);
          setState(result.status);
        })
        .catch(() => {
          if (current.cancelled) return;
          run.current = null;
          setState("error");
        });
    };
    setText(null);
    setState("listening");
    recorder.start();
  }, [stream, cancel]);

  const reset = useCallback(() => {
    cancel();
    setText(null);
    setState("idle");
  }, [cancel]);

  // A stream that goes away (microphone stopped, device lost) ends a recording in progress.
  useEffect(() => {
    if (stream === null && run.current) {
      cancel();
      setText(null);
      setState("idle");
    }
  }, [stream, cancel]);

  useEffect(() => cancel, [cancel]);

  return { state, text, supported, start, reset };
}
