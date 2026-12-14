"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AnswerRecorderSnapshot } from "./answer-recorder";
import { createLiveCaption } from "./live-caption";

/** The live caption of the answer being recorded: it listens only while the recording runs, and a new
 * take starts empty. */
export function useLiveCaption(
  status: AnswerRecorderSnapshot["status"],
  held: boolean,
  options?: Parameters<typeof createLiveCaption>[0],
) {
  const [caption] = useState(() => createLiveCaption(options));
  const previous = useRef<AnswerRecorderSnapshot["status"]>("idle");
  useEffect(() => {
    if (previous.current === "idle" && status !== "idle") caption.reset();
    previous.current = status;
    if (status === "recording" && !held) caption.start();
    else caption.stop();
  }, [caption, status, held]);
  useEffect(() => () => caption.dispose(), [caption]);
  return useSyncExternalStore(
    caption.subscribe,
    caption.getSnapshot,
    caption.getSnapshot,
  );
}
