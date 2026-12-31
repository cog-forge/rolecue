"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  CameraOff,
  FileText,
  Info,
  LoaderCircle,
  ScanEye,
  ShieldAlert,
  Smartphone,
  UserX,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  VideoAnalysis as Analysis,
  VideoEventType,
} from "../schemas/video-analysis-schema";
import { useApplicationErrorMessage } from "../utils/application-errors";
import type { useVideoAnalysisState } from "../utils/use-video-analysis";
import {
  activeEventIndex,
  formatEventRange,
  isInFlight,
} from "../utils/video-analysis";

const eventIcons: Record<VideoEventType, LucideIcon> = {
  PHONE_USAGE: Smartphone,
  DOCUMENT_USAGE: FileText,
  PARTICIPANT_ABSENT: UserX,
  EXTERNAL_INTERACTION: Users,
  CAMERA_OBSTRUCTED: CameraOff,
  LOOKING_AWAY: ScanEye,
  OTHER: Info,
};

// The Recruiter's on-demand AI analysis of the recording. Nothing here runs by itself: the panel reads what is
// already stored, and the analyzer is called only after the Recruiter presses the button. The events are
// observations to review, labelled as AI output; they never decide anything. Pressing an event moves the video.
export function VideoAnalysis({
  state,
  ask,
  recordingReady,
  currentMs,
  onSeek,
}: ReturnType<typeof useVideoAnalysisState> & {
  recordingReady: boolean;
  // Where the video is now, to mark the event it is showing.
  currentMs: number;
  // Moves the video to a time in milliseconds.
  onSeek: (ms: number) => void;
}) {
  const t = useTranslations("recruiter.applications.analysis");
  const tCommon = useTranslations("common");
  const errorMessage = useApplicationErrorMessage();
  const [confirmOpen, setConfirmOpen] = useState(false);
  // The screen shows the panel only when the server has the feature on; until then there is nothing to show.
  // A stored result stays readable when the server can no longer run a new analysis.
  if (!state.data || (!state.data.available && !state.data.analysis))
    return null;

  const analysis = state.data.analysis;
  const canAsk =
    state.data.available &&
    recordingReady &&
    (analysis === null ||
      (analysis.status === "failed" &&
        analysis.attempts < analysis.max_attempts));

  return (
    <div className="space-y-4" aria-live="polite">
      {analysis?.status === "succeeded" ? (
        <AnalysisResult
          analysis={analysis}
          currentMs={currentMs}
          onSeek={onSeek}
        />
      ) : isInFlight(analysis) ? (
        <div role="status" className="space-y-2 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <LoaderCircle
              className="size-4 animate-spin motion-reduce:animate-none"
              aria-hidden
            />
            {t(analysis?.status === "queued" ? "queued" : "running")}
          </p>
          <p className="text-muted-foreground">{t("runningHint")}</p>
        </div>
      ) : (
        <>
          {analysis?.status === "failed" && (
            <p role="alert" className="text-sm text-destructive">
              {t(`failed.${analysis.failure_reason ?? "provider"}`)}
              {analysis.attempts >= analysis.max_attempts
                ? ` ${t("attemptsUsed")}`
                : ""}
            </p>
          )}
          <p className="text-sm text-muted-foreground">{t("intro")}</p>
        </>
      )}
      {canAsk && (
        <div className="space-y-2">
          <Button
            className="h-11"
            variant="outline"
            disabled={ask.isPending}
            aria-busy={ask.isPending}
            onClick={() => {
              ask.reset();
              setConfirmOpen(true);
            }}
          >
            {ask.isPending ? (
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden
              />
            ) : (
              <ShieldAlert className="size-4" aria-hidden />
            )}
            {ask.isPending
              ? t("starting")
              : t(analysis?.status === "failed" ? "retry" : "button")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("privacy")}</p>
        </div>
      )}
      {!recordingReady && analysis === null && (
        <p className="text-sm text-muted-foreground">{t("noRecording")}</p>
      )}
      {ask.isError && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(ask.error, t("askFailed"))}
        </p>
      )}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("confirmTitle")}</DialogTitle>
            <DialogDescription>{t("confirmBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() => setConfirmOpen(false)}
            >
              {tCommon("actions.cancel")}
            </Button>
            <Button
              type="button"
              className="h-11"
              onClick={() => {
                setConfirmOpen(false);
                ask.reset();
                ask.mutate();
              }}
            >
              {t("confirmAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AnalysisResult({
  analysis,
  currentMs,
  onSeek,
}: {
  analysis: Analysis;
  currentMs: number;
  onSeek: (ms: number) => void;
}) {
  const t = useTranslations("recruiter.applications.analysis");
  const active = activeEventIndex(analysis.events, currentMs);
  return (
    <div className="space-y-4">
      {analysis.summary && (
        <section aria-labelledby="analysis-summary" className="space-y-1">
          <h3 id="analysis-summary" className="text-lg font-bold">
            {t("summary")}
          </h3>
          <p className="text-sm text-muted-foreground">{analysis.summary}</p>
        </section>
      )}
      <section aria-labelledby="analysis-events" className="space-y-2">
        <h3 id="analysis-events" className="text-lg font-bold">
          {t("events", { count: analysis.events.length })}
        </h3>
        {analysis.events.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noEvents")}</p>
        ) : (
          <ol className="space-y-2">
            {analysis.events.map((event, index) => {
              const Icon = eventIcons[event.type];
              const range = formatEventRange(event);
              const seekable = event.start_ms !== null;
              const body = (
                <>
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">
                      <Icon aria-hidden />
                      {t(`types.${event.type}`)}
                    </Badge>
                    {range && (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {range}
                      </span>
                    )}
                  </span>
                  <span className="mt-1.5 block text-sm">
                    {event.description}
                  </span>
                  {event.evidence && (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {event.evidence}
                    </span>
                  )}
                </>
              );
              const className = `block w-full rounded-xl border p-3 text-left ${
                active === index
                  ? "border-rolecue-brand bg-rolecue-brand/5"
                  : "bg-card"
              }`;
              return (
                <li key={index}>
                  {seekable ? (
                    <button
                      type="button"
                      className={`${className} transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring`}
                      aria-current={active === index ? "true" : undefined}
                      aria-label={t("jump", {
                        type: t(`types.${event.type}`),
                        time: range ?? "",
                      })}
                      onClick={() => onSeek(event.start_ms ?? 0)}
                    >
                      {body}
                    </button>
                  ) : (
                    <div className={className}>{body}</div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>
      <p className="text-xs text-muted-foreground">{t("disclaimer")}</p>
    </div>
  );
}
