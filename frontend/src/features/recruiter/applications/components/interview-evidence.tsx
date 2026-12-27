"use client";
import { LoadingMorph } from "@/components/ui/loading-morph";
import { ErrorState } from "@/components/ui/error-state";

import { useCallback, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  FileText,
  LoaderCircle,
  PencilLine,
  ScanSearch,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  applicationKeys,
  getApplicationRecording,
  getApplicationTranscript,
} from "../api/applications";
import type { ApplicationInterview } from "../schemas/application-detail-schema";
import type { Transcript } from "../schemas/interview-evidence-schema";
import { groupByQuestion } from "@/features/report/utils/question-groups";
import { useApplicationErrorMessage } from "../utils/application-errors";
import { VideoAnalysis } from "./video-analysis";
import { VideoQuestionTimelineCard } from "@/features/analytics/components/video-question-timeline-card";
import { useVideoAnalysisState } from "../utils/use-video-analysis";

// Evidence is loaded for the selected result. The browser reads video metadata and waits for playback. When the
// server has video analysis on, the analysis sits beside the recording and moves it; the transcript then goes
// below. Without it the screen is the recording beside the transcript.
export function InterviewEvidence({
  postingId,
  applicationId,
  interview,
  onRefresh,
  isRefreshing = false,
}: {
  postingId: string;
  applicationId: string;
  interview: ApplicationInterview;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}) {
  const t = useTranslations("recruiter.applications.evidence");
  const ta = useTranslations("recruiter.applications.analysis");
  const video = useRef<HTMLVideoElement>(null);
  const [currentMs, setCurrentMs] = useState(0);
  const analysis = useVideoAnalysisState(postingId, applicationId);
  const analysisOn =
    analysis.state.data?.available === true &&
    (interview.record_status === "ready" ||
      Boolean(analysis.state.data.analysis));
  const recordingReady = interview.record_status === "ready";
  const recordingPending =
    interview.record_status === "uploading" ||
    interview.record_status === "processing";

  // The video is moved by the analysis. A video whose metadata has not loaded yet moves once it has.
  const seek = useCallback((ms: number) => {
    const element = video.current;
    if (!element) return;
    const go = () => {
      element.currentTime = ms / 1000;
      void element.play().catch(() => {});
    };
    if (element.readyState >= 1) go();
    else element.addEventListener("loadedmetadata", go, { once: true });
    element.scrollIntoView({ block: "nearest" });
  }, []);
  const track = useCallback((ms: number) => {
    // Half a second is finer than any event and keeps the list from redrawing on every frame.
    setCurrentMs((previous) =>
      Math.floor(previous / 500) === Math.floor(ms / 500) ? previous : ms,
    );
  }, []);

  const transcript = (
    <section className="min-w-0 overflow-hidden rounded-2xl bg-card shadow-card ring-1 ring-border/70">
      <h2
        id="interview-transcript"
        className="flex items-center gap-2.5 border-b bg-rolecue-brand/5 px-4 py-3 text-base font-bold"
      >
        <FileText aria-hidden className="size-4 text-rolecue-brand" />
        {t("transcript")}
      </h2>
      <div
        role="region"
        aria-labelledby="interview-transcript"
        tabIndex={0}
        className={`overflow-y-auto overscroll-y-contain px-4 py-4 outline-offset-[-3px] ${
          analysisOn
            ? "max-h-96"
            : "max-h-96 xl:max-h-[clamp(21rem,36vw,27rem)]"
        }`}
      >
        {interview.completed_at === null ? (
          <p className="text-sm text-muted-foreground">
            {t("transcriptLocked")}
          </p>
        ) : (
          <TranscriptBody postingId={postingId} applicationId={applicationId} />
        )}
      </div>
    </section>
  );

  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <section
          aria-labelledby="interview-recording"
          className="min-w-0 overflow-hidden rounded-2xl bg-card shadow-card ring-1 ring-border/70"
        >
          <h2
            id="interview-recording"
            className="flex items-center gap-2.5 px-4 py-3 text-base font-bold"
          >
            <Video aria-hidden className="size-4 text-rolecue-brand" />
            {t("recording")}
          </h2>
          <div className="px-3 pb-3">
            {recordingReady ? (
              <RecordingPlayer
                postingId={postingId}
                applicationId={applicationId}
                videoRef={video}
                onTime={track}
              />
            ) : (
              <div
                role={recordingPending ? "status" : undefined}
                className="flex flex-wrap items-center gap-3 px-1 py-2 text-sm text-muted-foreground"
              >
                <p className="inline-flex items-center gap-2">
                  {recordingPending && (
                    <LoaderCircle
                      className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
                      aria-hidden
                    />
                  )}
                  <span>{t(`recordStatus.${interview.record_status}`)}</span>
                </p>
                {recordingPending && onRefresh && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 bg-card"
                    disabled={isRefreshing}
                    aria-busy={isRefreshing}
                    onClick={onRefresh}
                  >
                    {isRefreshing ? t("checking") : t("checkAgain")}
                  </Button>
                )}
              </div>
            )}
          </div>
        </section>

        {analysisOn ? (
          <section
            aria-labelledby="interview-analysis"
            className="min-w-0 overflow-hidden rounded-2xl bg-card shadow-card ring-1 ring-border/70"
          >
            <h2
              id="interview-analysis"
              className="flex items-center gap-2.5 border-b bg-rolecue-brand/5 px-4 py-3 text-base font-bold"
            >
              <ScanSearch aria-hidden className="size-4 text-rolecue-brand" />
              {ta("heading")}
            </h2>
            <div className="max-h-[clamp(21rem,44vw,36rem)] overflow-y-auto overscroll-y-contain px-4 py-4">
              <VideoAnalysis
                {...analysis}
                recordingReady={recordingReady}
                currentMs={currentMs}
                onSeek={seek}
              />
            </div>
          </section>
        ) : (
          transcript
        )}
      </div>
      {analysisOn && recordingReady && (
        <VideoQuestionTimelineCard
          postingId={postingId}
          applicationId={applicationId}
          onSeek={seek}
        />
      )}
      {analysisOn && transcript}
    </div>
  );
}

function RecordingPlayer({
  postingId,
  applicationId,
  videoRef,
  onTime,
}: {
  postingId: string;
  applicationId: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onTime: (ms: number) => void;
}) {
  const t = useTranslations("recruiter.applications.evidence");
  const errorMessage = useApplicationErrorMessage();
  const user = useSessionUser();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const resume = useRef({ time: 0, play: false });
  const refreshing = useRef(false);
  const automaticRenewalAt = useRef(0);
  const query = useQuery({
    queryKey: applicationKeys.recording(user.id, postingId, applicationId),
    queryFn: ({ signal }) =>
      getApplicationRecording(postingId, applicationId, signal),
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

  if (query.isPending)
    return (
      <div role="status">
        <Skeleton className="aspect-video max-h-[65vh] w-full rounded-xl" />
        <span className="sr-only">{t("gettingLink")}</span>
      </div>
    );
  if (query.isError)
    return (
      <ErrorState
        variant="compact"
        description={errorMessage(query.error, t("linkFailed"))}
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  const recording = query.data;
  const { url, expires_at: expiresAt } = recording;
  if (!url)
    return (
      <p className="text-sm text-muted-foreground">{t("linkUnavailable")}</p>
    );

  const shouldRenew = () =>
    expiresAt !== null &&
    Date.now() >= Date.parse(expiresAt) &&
    Date.now() - automaticRenewalAt.current > 10_000;
  const refresh = (video?: HTMLVideoElement) => {
    if (refreshing.current) return;
    if (video) {
      resume.current = { time: video.currentTime, play: !video.paused };
    }
    refreshing.current = true;
    setFailedUrl(null);
    void query.refetch().finally(() => {
      refreshing.current = false;
    });
  };
  const renew = (video: HTMLVideoElement) => {
    automaticRenewalAt.current = Date.now();
    refresh(video);
  };

  return (
    <div className="space-y-3">
      <video
        key={query.dataUpdatedAt}
        ref={videoRef}
        src={url}
        controls
        playsInline
        preload="metadata"
        aria-label={t("recording")}
        className="aspect-video max-h-[65vh] w-full rounded-xl bg-black object-contain"
        hidden={failedUrl === url}
        onLoadedMetadata={(event) => {
          const video = event.currentTarget;
          if (resume.current.time > 0) video.currentTime = resume.current.time;
          if (resume.current.play) void video.play().catch(() => {});
        }}
        onTimeUpdate={(event) => onTime(event.currentTarget.currentTime * 1000)}
        onSeeked={(event) => onTime(event.currentTarget.currentTime * 1000)}
        onPlay={(event) => {
          if (shouldRenew()) renew(event.currentTarget);
        }}
        onSeeking={(event) => {
          if (shouldRenew()) renew(event.currentTarget);
        }}
        onError={(event) => {
          if (shouldRenew()) {
            renew(event.currentTarget);
          } else if (!refreshing.current) {
            const video = event.currentTarget;
            resume.current = { time: video.currentTime, play: !video.paused };
            setFailedUrl(url);
          }
        }}
      />
      {query.isFetching && (
        <LoadingMorph variant="compact" label={t("gettingLink")} />
      )}
      {failedUrl === url && !query.isFetching && (
        <ErrorState
          variant="compact"
          description={t("playFailed")}
          onRetry={() => refresh()}
        />
      )}
    </div>
  );
}

function TranscriptBody({
  postingId,
  applicationId,
}: {
  postingId: string;
  applicationId: string;
}) {
  const t = useTranslations("recruiter.applications.evidence");
  const errorMessage = useApplicationErrorMessage();
  const user = useSessionUser();
  const query = useQuery({
    queryKey: applicationKeys.transcript(user.id, postingId, applicationId),
    queryFn: ({ signal }) =>
      getApplicationTranscript(postingId, applicationId, signal),
    staleTime: Infinity,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  if (query.isPending)
    return <LoadingMorph variant="compact" label={t("transcriptLoading")} />;
  if (query.isError)
    return (
      <ErrorState
        variant="compact"
        description={errorMessage(query.error, t("transcriptFailed"))}
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  const turns = query.data.turns;
  if (turns.length === 0)
    return <p className="text-sm text-muted-foreground">{t("noQuestions")}</p>;
  return (
    <ol className="space-y-5 text-sm">
      {groupByQuestion(turns).map(({ core, followUps }) => (
        <li key={core.position} className="space-y-2 rounded-xl bg-muted p-4">
          <p className="text-xs font-semibold text-rolecue-brand">
            {t("question", { position: core.question_number })}
          </p>
          <p className="font-medium [overflow-wrap:anywhere]">
            {core.question}
          </p>
          <AnswerText turn={core} />
          {followUps.length > 0 && (
            <ol className="mt-3 space-y-3 pl-4">
              {followUps.map((turn) => (
                <li key={turn.position} className="space-y-1">
                  <p className="text-xs font-semibold text-rolecue-brand">
                    {t("followUp")}
                  </p>
                  <p className="font-medium [overflow-wrap:anywhere]">
                    {turn.question}
                  </p>
                  <AnswerText turn={turn} />
                </li>
              ))}
            </ol>
          )}
        </li>
      ))}
    </ol>
  );
}

/** The answer that was scored. A Candidate may correct what speech-to-text heard; then both can be read. */
function AnswerText({ turn }: { turn: Transcript["turns"][number] }) {
  const t = useTranslations("recruiter.applications.evidence");
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <p className="leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
        {turn.skipped ? t("skipped") : (turn.answer ?? t("noAnswer"))}
      </p>
      {turn.heard && (
        <div className="space-y-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(!open)}
          >
            <PencilLine aria-hidden />
            {t(open ? "hideHeard" : "edited")}
          </Button>
          <p
            id={id}
            hidden={!open}
            className="rounded-xl bg-background p-3 leading-relaxed text-muted-foreground [overflow-wrap:anywhere]"
          >
            {turn.heard}
          </p>
        </div>
      )}
    </>
  );
}
