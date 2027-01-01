"use client";
import { RoomLoading } from "./room-loading";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useReducedMotion } from "motion/react";
import { useRoomFarewell } from "../session/room-farewell";
import { getInterviewReport, reportKeys } from "@/features/report/api/report";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { CircleAlert, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { INTERVIEW_REST } from "@/components/avatar-viewer/motions/presets";
import { StudioBackdrop } from "@/components/avatar-viewer/studio-backdrop";
import type { EnvironmentStatus } from "@/components/avatar-viewer/environment/environment-state";
import { cn } from "@/lib/utils";
import { routes } from "@/config/routes";
import type { TransportEnd } from "../transport/interview-transport";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { interviewKeys } from "../api/keys";
import { getRoomDetails } from "../api/room-details";
import { useMicrophone } from "../audio/use-microphone";
import type {
  AvatarPerformance,
  AvatarDirector,
  PerformanceState,
} from "@/components/avatar-viewer/avatar-director";
import { useInterviewerSpeech } from "@/components/avatar-viewer/lipsync/use-interviewer-speech";
import type { InterviewState } from "../machine/interview-machine";
import {
  InterviewerPlaybackProvider,
  useInterviewerPlayback,
  useInterviewerPlaybackController,
  useInterviewerPlaybackStatus,
} from "../playback/interviewer-playback";
import {
  useInterviewRecording,
  type RecordingMode,
} from "../recording/use-interview-recording";
import type { SessionRecorderSnapshot } from "../recording/session-recorder";
import { useRoomEntrance } from "../session/room-entrance";
import { useInterviewSession } from "../session/use-interview-session";
import {
  VoiceInterruptContext,
  useVoiceInterrupt,
} from "../session/use-voice-interrupt";
import type { CameraSnapshot } from "../video/camera-capture";
import { useCamera } from "../video/use-camera";
import { InterviewerAvatar } from "./interviewer-avatar";
import { RoomTranscript } from "./room-transcript";
import { RoomAnswer } from "./room-answer";
import { RoomClosingSkip } from "./room-closing-skip";
import { RoomStatus } from "./room-status";
import { RoomTimer } from "./room-timer";
import { RoomDock } from "./room-controls";
import { RoomLeave } from "./room-leave";
import { roomGlass } from "./room-control-button";
import { RoomSelfView } from "./room-self-view";
import {
  RecordingGate,
  RecordingIndicator,
  RecordingNotice,
  RecordingUploadPanel,
} from "./room-recording";
import { defaultRoom, roomBackgrounds } from "./room-backgrounds";
import type { CameraView } from "./room-more";

/** Ends after which the session may still be running on the server, so Leave can still end it. A
 * completed session, a closed recruitment window and a session this account cannot open cannot. */
const leavableEnds: ReadonlySet<TransportEnd["reason"]> = new Set([
  "superseded",
  "protocol",
  "gave-up",
]);

/** Shown after completion so the Candidate sees it before the report opens. */
const REPORT_REDIRECT_MS = 1500;
const scripted =
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_INTERVIEW_TRANSPORT === "scripted";

export function InterviewRoom({
  interviewId,
  performance,
  onDirectorReady,
}: {
  performance?: AvatarPerformance;
  onDirectorReady?: (director: AvatarDirector | null) => void;
  interviewId: string;
}) {
  const user = useSessionUser();
  return (
    <InterviewerPlaybackProvider key={`${user.id}:${interviewId}`}>
      <LiveRoom
        userId={user.id}
        interviewId={interviewId}
        performance={performance}
        onDirectorReady={onDirectorReady}
      />
    </InterviewerPlaybackProvider>
  );
}

/** The recording's camera, shown in the self-view of a recruitment room. */
function recordingSelfView(recorder: SessionRecorderSnapshot): CameraSnapshot {
  return {
    status:
      recorder.status === "recording"
        ? "active"
        : recorder.status === "requesting"
          ? "requesting"
          : recorder.status === "error"
            ? "error"
            : "off",
    stream: recorder.stream,
    requestPending: recorder.status === "requesting",
    error: recorder.error,
    code: null,
  };
}

function performanceState(
  phase: InterviewState,
  playing: boolean,
): PerformanceState {
  if (playing) return "speaking";
  switch (phase) {
    case "LISTENING":
      return "listening";
    case "ASSET_LOADING":
    case "PROCESSING_ANSWER":
    case "TRANSITIONING":
      return "processing";
    default:
      return "idle";
  }
}

function LiveRoom({
  userId,
  interviewId,
  performance: suppliedPerformance,
  onDirectorReady,
}: {
  performance?: AvatarPerformance;
  onDirectorReady?: (director: AvatarDirector | null) => void;
  userId: string;
  interviewId: string;
}) {
  const t = useTranslations("candidate.interviewRoom");
  const router = useRouter();
  const validId = z.uuid().safeParse(interviewId).success;
  const details = useQuery({
    queryKey: [...interviewKeys.detail(interviewId), "room-context", userId],
    queryFn: ({ signal }) => getRoomDetails(interviewId, signal),
    enabled: validId,
    retry: false,
  });
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [sceneStatus, setSceneStatus] = useState<EnvironmentStatus>({
    state: "loading",
    progress: 0,
  });
  const [cameraView, setCameraView] = useState<CameraView>("conversation");
  const [sceneReady, setSceneReady] = useState(false);
  const camera = useCamera();
  const microphone = useMicrophone();
  // Recruitment only: the recording starts before the interview, which waits for it. Practice
  // never records and never calls the recording API.
  const recordingMode: RecordingMode =
    details.data?.type !== "recruitment"
      ? "off"
      : details.data.completed_at === null
        ? "live"
        : "finished";
  const recording = useInterviewRecording({
    interviewId,
    ownerId: userId,
    mode: recordingMode,
    micMuted: microphone.snapshot.muted,
    micStream: microphone.snapshot.stream,
    microphoneTrack: microphone.acquireTrack,
  });
  const canStart =
    validId &&
    details.data !== undefined &&
    (recordingMode !== "live" || recording.recorder.started);
  const entrance = useRoomEntrance(
    userId,
    interviewId,
    canStart,
    details.data?.completed_at === null && !details.isError,
    sceneStatus.state === "ready",
  );
  const { view, session } = useInterviewSession(
    interviewId,
    canStart && !entrance.pending,
  );
  const completed = view.phase === "COMPLETED";
  const reduced = !!useReducedMotion();
  const farewell = useRoomFarewell({
    completed,
    live:
      !view.completionSource &&
      view.leaving !== "submitting" &&
      view.endReason !== "left" &&
      view.endReason !== "abandoned",
    ready: sceneStatus.state === "ready" && sceneReady,
    reduced,
  });
  const introducing = entrance.pending && canStart;
  const opening = introducing || (entrance.pending && details.isPending);
  const fullscreen = opening && !entrance.seated && !entrance.skipping;
  const loading = fullscreen && sceneStatus.state !== "ready";
  const room =
    roomBackgrounds.find((item) => item.id === details.data?.environment) ??
    defaultRoom;
  const executive = useMemo(
    () => ({
      pack: room.pack,
      entering: introducing,
      farewell: farewell.active,
      finish: entrance.finish,
      onSeated: entrance.onSeated,
    }),
    [room, introducing, farewell.active, entrance.finish, entrance.onSeated],
  );
  // Practice only, and only when an Admin turned it on (KAN-419).
  const voiceInterrupt = useVoiceInterrupt({
    interviewId,
    view,
    session,
    stream: microphone.snapshot.stream,
  });
  const playbackController = useInterviewerPlaybackController();
  const playback = useInterviewerPlayback();
  const playbackStatus = useInterviewerPlaybackStatus();
  const candidateSpeaking = microphone.snapshot.activity === "speaking";
  const state = performanceState(view.phase, playback.playing);
  // A turn without audio keeps the mouth released instead of flapping on text.
  const spokenTurn =
    playback.turn?.audio_status === "ready" ? playback.turn : null;
  const { mouth, speech } = useInterviewerSpeech(playback.audio, spokenTurn);
  const heard = useRef("");
  const onHeard = useCallback((words: string) => {
    heard.current = words;
  }, []);
  const livePerformance = useMemo<AvatarPerformance>(
    () => ({
      state,
      candidateSpeaking,
      heard: () => heard.current,
      emotion: state === "speaking" ? { happy: 0.15 } : INTERVIEW_REST,
      mouth,
      speech,
    }),
    [state, candidateSpeaking, mouth, speech],
  );
  const performance = suppliedPerformance ?? livePerformance;

  // A session that ended while the socket was away (the time-limit job, a reconnect check) ends without
  // session.completed: read how it ended from the session itself.
  const endUnknown = completed && view.endReason === null;
  const { refetch: refetchDetails } = details;
  useEffect(() => {
    if (endUnknown) void refetchDetails();
  }, [endUnknown, refetchDetails]);
  const endReason = view.endReason ?? details.data?.end_reason ?? null;
  const { finish: finishRecording, pause: pauseRecording } = recording;
  const recordingOn = recording.enabled;
  const interrupted = view.end !== null && view.end.reason !== "completed";
  useEffect(() => {
    if (recordingOn && completed) void finishRecording();
  }, [recordingOn, completed, finishRecording]);
  useEffect(() => {
    if (recordingOn && interrupted) pauseRecording();
  }, [recordingOn, interrupted, pauseRecording]);
  // A recruitment report opens once its recording is uploaded; until then the room shows the upload.
  // The closing line is heard (or skipped, or capped) before the room leaves (KAN-415).
  const sessionType = view.sessionType ?? details.data?.type ?? null;
  const applicationId = details.data?.application_id ?? null;
  const completionHref =
    sessionType === "recruitment" && applicationId
      ? routes.application(applicationId)
      : routes.reports.detail(interviewId);
  const exitHref =
    sessionType === "recruitment"
      ? applicationId
        ? routes.application(applicationId)
        : routes.applications
      : routes.history;
  // Warn before closing or refreshing the tab while an interview session is actively running.
  const warnBeforeUnload =
    canStart &&
    !completed &&
    view.end === null &&
    details.data?.completed_at === null;
  useEffect(() => {
    if (!warnBeforeUnload) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [warnBeforeUnload]);
  const leaveForReport =
    completed &&
    view.closing !== "playing" &&
    (!recordingOn || recording.upload.status === "ready");
  const client = useQueryClient();
  const [fadeOut, setFadeOut] = useState(false);
  const [redirectDue, setRedirectDue] = useState(false);
  useEffect(() => {
    if (!leaveForReport) return;
    const timer = window.setTimeout(
      () => setRedirectDue(true),
      REPORT_REDIRECT_MS,
    );
    const fade = reduced
      ? window.setTimeout(() => setFadeOut(true), REPORT_REDIRECT_MS - 250)
      : undefined;
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(fade);
    };
  }, [leaveForReport, reduced]);
  useEffect(() => {
    if (!leaveForReport || !redirectDue) return;
    if (!farewell.active) {
      router.replace(completionHref);
      return;
    }
    // Start reading the practice result at the original redirect deadline.
    if (sessionType === "practice")
      void client.prefetchQuery({
        queryKey: reportKeys.detail(userId, interviewId),
        queryFn: ({ signal }) => getInterviewReport(interviewId, signal),
      });
  }, [
    leaveForReport,
    redirectDue,
    farewell.active,
    router,
    completionHref,
    client,
    sessionType,
    userId,
    interviewId,
  ]);
  const cinematic = fullscreen || farewell.active;
  const fading =
    farewell.fading ||
    (leaveForReport &&
      ((farewell.finished && redirectDue) || (reduced && fadeOut)));
  const available = validId && details.data !== undefined && !details.isError;
  // Wait for the session context and any required recording before mounting the intro.
  const waitingForStage =
    validId &&
    !details.isError &&
    (details.isPending || (entrance.pending && !canStart));
  const canLeave =
    available &&
    details.data.completed_at === null &&
    !completed &&
    (view.end === null || leavableEnds.has(view.end.reason));
  // Without an interviewer canvas a 3D room can't render, so its still stays.
  const roomSceneStatus: EnvironmentStatus = available
    ? sceneStatus
    : !validId || details.isError
      ? { state: "fallback", reason: "unsupported" }
      : { state: "loading", progress: 0 };
  // Only with a picture, or with a reason why there is none.
  const picture = recordingOn
    ? recordingSelfView(recording.recorder)
    : camera.snapshot;
  const selfView =
    picture.stream || picture.status === "requesting" || picture.error
      ? picture
      : null;
  const canType =
    !typing &&
    view.draft === null &&
    !view.sending &&
    view.turn !== null &&
    view.questionNumber !== 0 &&
    (view.phase === "LISTENING" || view.phase === "INTERVIEWER_SPEAKING");
  return (
    <VoiceInterruptContext.Provider value={voiceInterrupt}>
      <TooltipProvider delayDuration={250}>
        <section
          aria-label={t("label")}
          data-background={room.id}
          data-scene-status={roomSceneStatus.state}
          data-performance-state={performance.state}
          className="fixed inset-0 z-30 isolate overflow-hidden bg-(--rolecue-surface-dark) text-(--rolecue-on-dark)"
        >
          <h1 className="sr-only">{t("label")}</h1>
          <div
            aria-label={t("stage")}
            className={cn(
              "absolute inset-0 overflow-hidden",
              cinematic && "z-50",
            )}
          >
            {waitingForStage ? (
              <div
                aria-hidden
                className="absolute inset-0 flex items-center justify-center bg-(--rolecue-surface-dark-raised) p-6"
              >
                <Skeleton className="h-32 w-32 rounded-full bg-white/10" />
              </div>
            ) : available ? (
              <InterviewerAvatar
                executive={executive}
                performance={performance}
                onDirectorReady={onDirectorReady}
                userId={userId}
                session={details.data}
                atmosphere="warm"
                cameraView={cameraView}
                viewResetSignal={0}
                onReadyChange={setSceneReady}
                backgroundSrc={room.image}
                onEnvironmentStatusChange={setSceneStatus}
              />
            ) : (
              <StudioBackdrop immersive src={room.image} />
            )}
            {loading && <RoomLoading />}
            {farewell.active && (
              <p
                role="status"
                className="absolute bottom-8 inset-x-4 z-10 mx-auto w-fit rounded-2xl bg-(--rolecue-surface-dark)/80 px-5 py-3 text-center text-sm font-medium text-(--rolecue-on-dark)"
              >
                {t(
                  endReason === "timed_out"
                    ? "status.timedOutTitle"
                    : endReason === "stopped_early"
                      ? "status.stoppedEarlyTitle"
                      : "status.completedTitle",
                )}
              </p>
            )}
            {(farewell.active || (fullscreen && introducing)) && (
              <Button
                type="button"
                className="absolute right-4 top-4 z-60 min-h-11 cursor-pointer rounded-full bg-(--rolecue-surface-dark)/80 text-(--rolecue-on-dark) hover:bg-(--rolecue-surface-dark)"
                onClick={
                  farewell.active
                    ? () => {
                        session.skipClosing();
                        farewell.skip();
                      }
                    : entrance.skip
                }
              >
                {t(farewell.active ? "closing.skip" : "skipIntro")}
              </Button>
            )}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-linear-to-b from-(--rolecue-surface-dark)/30 to-transparent to-18%"
            />
          </div>
          <header
            inert={cinematic}
            className={cn(
              "absolute inset-x-3 top-3 z-30 flex items-center justify-between gap-3 pt-[env(safe-area-inset-top)] motion-safe:transition-opacity motion-safe:duration-300 lg:inset-x-5 lg:top-5",
              cinematic && "opacity-0",
            )}
          >
            <div
              className={cn(
                "flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-3xl px-5 py-1.5 text-sm font-medium",
                roomGlass,
              )}
            >
              <span className="max-sm:sr-only">
                {t(`type.${sessionType ?? "unknown"}`)}
              </span>
              {view.questionNumber !== null && view.questionCount !== null && (
                <span className="tabular-nums sm:text-(--rolecue-on-dark-muted)">
                  {view.turn?.kind === "reverse"
                    ? t("reverse.label")
                    : view.questionNumber === 0
                      ? t("greeting.label")
                      : t("progress", {
                          position: view.questionNumber,
                          count: view.questionCount,
                        })}
                </span>
              )}
              {view.turn?.kind === "follow_up" &&
                view.turn.position === view.position && (
                  <span
                    data-testid="follow-up-label"
                    className="text-(--rolecue-on-dark-muted)"
                  >
                    {t("followUp.label")}
                  </span>
                )}
              <RoomTimer view={view} />
              {recordingOn && recordingMode === "live" && !completed && (
                <RecordingIndicator
                  recording={recording.recorder.status === "recording"}
                />
              )}
              {scripted && (
                <span className="text-(--rolecue-on-dark-muted)">
                  {t("preview")}
                </span>
              )}
            </div>
            <RoomLeave
              live={canLeave}
              sessionType={sessionType}
              userId={userId}
              exitHref={exitHref}
              submitting={view.leaving === "submitting"}
              unsent={
                view.draft !== null && view.draft.position === view.position
              }
              onSendUnsent={() => session.confirmDraft()}
              onLeave={() => {
                entrance.finish();
                void session.leave();
              }}
            />
          </header>
          {(details.isError || !validId) && (
            <div
              role="alert"
              className={`absolute inset-x-3 top-3 z-30 max-w-sm space-y-3 rounded-2xl p-4 text-sm ${roomGlass}`}
            >
              <p className="flex items-start gap-2">
                <CircleAlert
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-destructive"
                />
                <span>{validId ? t("detailsError") : t("invalidLink")}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {validId && (
                  <Button
                    variant="secondary"
                    className="cursor-pointer"
                    onClick={() => {
                      void details.refetch();
                    }}
                  >
                    <RotateCcw aria-hidden />
                    {t("retryInterviewer")}
                  </Button>
                )}
                <Button
                  asChild
                  variant="ghost"
                  className="cursor-pointer text-(--rolecue-on-dark) hover:bg-white/10 hover:text-(--rolecue-on-dark)"
                >
                  <Link href={routes.history}>{t("end.history")}</Link>
                </Button>
              </div>
            </div>
          )}
          <RoomDock
            concealed={cinematic}
            notices={
              <>
                {recordingMode === "live" && !recording.recorder.started && (
                  <RecordingGate
                    recorder={recording.recorder}
                    onRetry={recording.retryCamera}
                  />
                )}
                {recordingMode === "live" &&
                  recording.recorder.started &&
                  !completed &&
                  !interrupted && (
                    <RecordingNotice
                      recorder={recording.recorder}
                      onResume={recording.retryCamera}
                    />
                  )}
                {!farewell.active && view.closing === "playing" && (
                  <RoomClosingSkip session={session} />
                )}
                {validId && !introducing && (
                  <RoomStatus
                    view={
                      endReason === view.endReason
                        ? view
                        : { ...view, endReason }
                    }
                    exitHref={exitHref}
                    exitLabel={
                      sessionType === "recruitment"
                        ? t("end.application")
                        : undefined
                    }
                    playback={playbackStatus}
                    onPlay={() => playbackController.resume()}
                    onRetry={() => {
                      if (recordingMode === "live") recording.retryCamera();
                      session.retry();
                    }}
                    completion={
                      recordingOn ? (
                        <RecordingUploadPanel
                          upload={recording.upload}
                          interviewId={interviewId}
                          completionHref={completionHref}
                          openingToApplication={Boolean(applicationId)}
                          onRetry={recording.retryUpload}
                          onConfirmConsent={recording.confirmConsentAndRetry}
                          onGiveUp={recording.giveUp}
                        />
                      ) : undefined
                    }
                  />
                )}
              </>
            }
            answer={
              validId
                ? (above) => (
                    <RoomAnswer
                      onHeard={onHeard}
                      above={above}
                      quiet={transcriptOpen}
                      typing={typing}
                      onTypingChange={setTyping}
                      cameraStream={
                        recordingMode === "live"
                          ? recording.recorder.stream
                          : camera.snapshot.stream
                      }
                      cameraDisconnected={
                        recordingMode === "live"
                          ? recording.recorder.started &&
                            recording.recorder.cameraLost
                          : camera.snapshot.code === "device-lost"
                      }
                      view={view}
                      session={session}
                      microphone={microphone}
                    />
                  )
                : undefined
            }
            microphone={microphone}
            transcriptOpen={transcriptOpen}
            onTranscriptToggle={() => setTranscriptOpen((value) => !value)}
            camera={camera}
            cameraView={cameraView}
            onCameraViewChange={setCameraView}
            sceneReady={available && sceneReady}
            onType={canType ? () => setTyping(true) : undefined}
            recordingCamera={
              recordingOn
                ? {
                    status: recording.recorder.status,
                    live:
                      recordingMode === "live" &&
                      !completed &&
                      !interrupted &&
                      recording.recorder.started &&
                      !recording.recorder.limitReached,
                    onResume: recording.retryCamera,
                  }
                : undefined
            }
          />
          <div className="pointer-events-none absolute inset-x-3 top-20 bottom-24 max-sm:bottom-36 z-30 flex flex-col justify-between gap-3 *:pointer-events-auto md:left-auto md:w-88 lg:right-5 lg:bottom-5">
            {/* Kept while hidden, so it can follow new messages. */}
            <div
              id="room-transcript"
              data-open={transcriptOpen}
              inert={cinematic || !transcriptOpen}
              aria-hidden={!transcriptOpen}
              className={cn(
                "flex max-h-[46dvh] min-h-0 flex-1 flex-col overflow-hidden rounded-3xl [--glass-foreground:var(--rolecue-on-dark)] motion-safe:transition-[opacity,translate] motion-safe:duration-300 md:max-h-none",
                roomGlass,
                (cinematic || !transcriptOpen) && "translate-x-4 opacity-0",
                !transcriptOpen && "invisible",
              )}
            >
              <RoomTranscript
                entries={view.transcript}
                recruitment={sessionType === "recruitment"}
                onClose={() => setTranscriptOpen(false)}
              />
            </div>
            {selfView && (
              <RoomSelfView
                concealed={cinematic}
                delayed={opening && !entrance.skipping}
                camera={selfView}
              />
            )}
          </div>
          <div
            aria-hidden
            className={`pointer-events-none fixed inset-0 z-[70] bg-(--rolecue-surface-dark) transition-opacity duration-400 ${fading ? "opacity-100" : "opacity-0"}`}
          />
        </section>
      </TooltipProvider>
    </VoiceInterruptContext.Provider>
  );
}
