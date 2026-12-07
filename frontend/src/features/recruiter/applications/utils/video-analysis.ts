import type {
  VideoAnalysis,
  VideoAnalysisEvent,
} from "../schemas/video-analysis-schema";

// How often the screen reads an analysis that is still queued or running.
export const VIDEO_ANALYSIS_POLL_MS = 5_000;

// An analysis the System Handler still has work on: the screen keeps asking until it is not.
export function isInFlight(analysis: VideoAnalysis | null | undefined) {
  return analysis?.status === "queued" || analysis?.status === "running";
}

// 0:05 or 1:02:03, from milliseconds. Whole seconds, rounded down: a time shown is never ahead of the video.
export function formatVideoTime(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

// "0:14 – 0:19", "0:14" when only the start is known, null when the model gave no time.
export function formatEventRange(event: VideoAnalysisEvent) {
  if (event.start_ms === null) return null;
  const start = formatVideoTime(event.start_ms);
  if (event.end_ms === null || event.end_ms <= event.start_ms) return start;
  return `${start} – ${formatVideoTime(event.end_ms)}`;
}

// The event the video is showing now: the last one that has started and not ended. An event with no end holds
// for 3 seconds. Events without a start are never active.
const OPEN_EVENT_MS = 3_000;

export function activeEventIndex(
  events: readonly VideoAnalysisEvent[],
  currentMs: number,
) {
  let found = -1;
  events.forEach((event, index) => {
    if (event.start_ms === null) return;
    const end = event.end_ms ?? event.start_ms + OPEN_EVENT_MS;
    if (currentMs >= event.start_ms && currentMs <= end) found = index;
  });
  return found;
}
