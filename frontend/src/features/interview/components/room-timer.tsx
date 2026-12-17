"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Timer } from "lucide-react";
import type { InterviewSessionView } from "../session/interview-session";

/** The calm warning comes 5 minutes before the end, or halfway through a limit shorter than 10 minutes. */
const WARNING_MS = 5 * 60 * 1000;
const WINDOW_ONLY_MS = 60 * 60 * 1000;

export function warningThresholdMs(limitSeconds: number) {
  return Math.min(WARNING_MS, (limitSeconds * 1000) / 2);
}

/** mm:ss, or h:mm:ss for an hour or more; never negative. */
export function formatRemaining(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

/** The Candidate is answering, or their answer is on its way: time up lets it finish (§3.2). */
function answering(view: InterviewSessionView) {
  return (
    view.sending ||
    view.phase === "LISTENING" ||
    view.phase === "PROCESSING_ANSWER"
  );
}

/**
 * Time left of a recruitment interview (docs/interview-ws-protocol.md §3.2). It shows nothing without a
 * deadline (practice) and starts with the first question. A posting without a duration only has its
 * interview window as a deadline, so it is shown once that is less than an hour away.
 * The server ends the interview; this only counts down, warns calmly near the end and, at zero, says the
 * answer in progress may finish. It never blocks the Candidate.
 */
export function RoomTimer({
  view,
  now = Date.now,
}: {
  view: InterviewSessionView;
  now?: () => number;
}) {
  const t = useTranslations("candidate.interviewRoom.timer");
  const { deadlineAt, timeLimitSeconds } = view;
  const running = deadlineAt !== null && view.phase !== "COMPLETED";
  const [current, setCurrent] = useState(now);
  useEffect(() => {
    if (!running) return;
    const tick = () => setCurrent(now());
    // The first tick right away: the clock may have been idle since mount, before the deadline was known.
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [running, now]);

  if (deadlineAt === null) return null;
  if (view.phase === "COMPLETED") return null;
  const remaining = deadlineAt - current;
  if (timeLimitSeconds === null && remaining > WINDOW_ONLY_MS) return null;
  const timeUp = remaining <= 0;
  const warning =
    !timeUp &&
    remaining <=
      (timeLimitSeconds === null
        ? WARNING_MS
        : warningThresholdMs(timeLimitSeconds));
  const label = timeUp
    ? answering(view)
      ? t("finishingAnswer")
      : t("timeUp")
    : t("remaining", { time: formatRemaining(remaining) });
  return (
    <span
      data-testid="room-timer"
      data-state={timeUp ? "up" : warning ? "warning" : "running"}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs tabular-nums ${
        timeUp
          ? "border-destructive/50 bg-destructive/20 text-(--rolecue-on-dark)"
          : warning
            ? "border-primary/50 bg-primary/20 text-(--rolecue-on-dark)"
            : "border-white/15 text-(--rolecue-on-dark-muted)"
      }`}
    >
      <Timer aria-hidden className="size-3" />
      <span aria-hidden>{label}</span>
      {/* Announced once when the warning starts and once at zero, not every second. */}
      <span role="status" className="sr-only">
        {timeUp ? label : warning ? t("warning") : ""}
      </span>
    </span>
  );
}
