"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { INTERVIEW_REST } from "@/components/avatar-viewer/motions/presets";
import { StudioBackdrop } from "@/components/avatar-viewer/studio-backdrop";
import type { EnvironmentStatus } from "@/components/avatar-viewer/environment/environment-state";
import { environmentScenes } from "@/components/avatar-viewer/environment/scenes";
import { routes } from "@/config/routes";
import type { TransportEnd } from "../transport/interview-transport";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { interviewKeys } from "../api/keys";
import { getRoomDetails } from "../api/room-details";
import { useSavedRoom } from "../api/saved-room";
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
import type { CameraSnapshot } from "../video/camera-capture";
import { useCamera } from "../video/use-camera";
import { InterviewerAvatar } from "./interviewer-avatar";
import { RoomTranscript } from "./room-transcript";
import { RoomAnswer } from "./room-answer";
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
import {
  defaultRoomBackground,
  roomBackgrounds,
  type RoomBackgroundId,
} from "./room-backgrounds";
import type { CameraView } from "./room-audio-settings";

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
  const [transcriptOpen, setTranscriptOpen] = useState(true);
  const [expanded, setExpanded] = useState(false);
  // The room the candidate picked in this visit; until then the one saved in the setup, then the
  // default. A pick is not written back to the setup.
  const [picked, setBackground] = useState<RoomBackgroundId | null>(null);
  const saved = useSavedRoom(userId, details.data);
  const background = picked ?? saved.background ?? defaultRoomBackground;
  const [sceneStatus, setSceneStatus] = useState<EnvironmentStatus>({
    state: "loading",
    progress: 0,
  });
  const [cameraView, setCameraView] = useState<CameraView>("conversation");
  const [reset, setReset] = useState(0);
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
  });
  const canStart =
    validId &&
    details.data !== undefined &&
    (recordingMode !== "live" || recording.recorder.started);
  const executive = background === "executive-3d";
  const entrance = useRoomEntrance(
    userId,
    interviewId,
    canStart,
    executive && details.data?.completed_at === null && !details.isError,
    saved.pending,
  );
  const introducing = entrance.pending && canStart;
  const { view, session } = useInterviewSession(
    interviewId,
    canStart && !entrance.pending,
  );
  const playbackController = useInterviewerPlaybackController();
  const playback = useInterviewerPlayback();
  const playbackStatus = useInterviewerPlaybackStatus();
  const candidateSpeaking = microphone.snapshot.activity === "speaking";
  const state = performanceState(view.phase, playback.playing);
  // A turn without audio keeps the mouth released instead of flapping on text.
  const spokenTurn =
    playback.turn?.audio_status === "ready" ? playback.turn : null;
  const { mouth, speech } = useInterviewerSpeech(playback.audio, spokenTurn);
  const livePerformance = useMemo<AvatarPerformance>(
    () => ({
      state,
      candidateSpeaking,
      emotion: state === "speaking" ? { happy: 0.15 } : INTERVIEW_REST,
      mouth,
      speech,
    }),
    [state, candidateSpeaking, mouth, speech],
  );
  const performance = suppliedPerformance ?? livePerformance;
  const completed = view.phase === "COMPLETED";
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
  const leaveForReport =
    completed && (!recordingOn || recording.upload.status === "ready");
  useEffect(() => {
    if (!leaveForReport) return;
    const timer = window.setTimeout(
      () => router.replace(routes.reports.detail(interviewId)),
      REPORT_REDIRECT_MS,
    );
    return () => window.clearTimeout(timer);
  }, [leaveForReport, interviewId, router]);
  const sessionType = view.sessionType ?? details.data?.type ?? null;
  const selectedBackground =
    roomBackgrounds.find((option) => option.id === background) ??
    roomBackgrounds[0];
  const available = validId && details.data !== undefined && !details.isError;
  // Until the saved room is known the stage stays plain, so the default room never flashes first.
  const choosingRoom =
    validId &&
    !details.isError &&
    (details.isPending || saved.pending || (entrance.pending && !canStart));
  const canLeave =
    available &&
    details.data.completed_at === null &&
    !completed &&
    (view.end === null || leavableEnds.has(view.end.reason));
  const environment =
    selectedBackground.scene && selectedBackground.scene !== "executive"
      ? environmentScenes[selectedBackground.scene]
      : undefined;
  // Without an interviewer canvas a 3D room can't render, so its still stays.
  const roomSceneStatus: EnvironmentStatus = !selectedBackground.scene
    ? { state: "off" }
    : available
      ? sceneStatus
      : !validId || details.isError
        ? { state: "fallback", reason: "unsupported" }
        : { state: "loading", progress: 0 };
  return (
    <TooltipProvider delayDuration={250}>
      <section
        aria-label={t("label")}
        data-background={background}
        data-scene-status={roomSceneStatus.state}
        data-performance-state={performance.state}
        className="fixed inset-0 z-30 isolate flex flex-col gap-2 overflow-hidden bg-neutral-950 px-3 pt-[max(12px,env(safe-area-inset-top))] pb-[max(12px,env(safe-area-inset-bottom))] text-white lg:gap-3 lg:p-4 xl:p-6"
      >
        <h1 className="sr-only">{t("label")}</h1>
        <header className="flex shrink-0 items-center justify-between gap-3">
          <div className="flex min-h-10 flex-wrap items-center gap-2 rounded-full border border-white/15 bg-neutral-900/80 px-4 py-1.5 text-xs lg:rounded-xl lg:bg-neutral-900">
            <span>{t(`type.${sessionType ?? "unknown"}`)}</span>
            {view.questionNumber !== null && view.questionCount !== null && (
              <span className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-white/80 tabular-nums">
                {view.questionNumber === 0
                  ? t("greeting.label")
                  : t("progress", {
                      position: view.questionNumber,
                      count: view.questionCount,
                    })}
              </span>
            )}
            <RoomTimer view={view} />
            {view.turn?.kind === "follow_up" &&
              view.turn.position === view.position && (
                <span
                  data-testid="follow-up-label"
                  className="rounded-full border border-white/25 bg-white/10 px-2 py-0.5 text-[10px] text-white"
                >
                  {t("followUp.label")}
                </span>
              )}
            {recordingOn && recordingMode === "live" && !completed && (
              <RecordingIndicator
                recording={recording.recorder.status === "recording"}
              />
            )}
            {scripted && (
              <span className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-white/65">
                {t("preview")}
              </span>
            )}
          </div>
          <RoomLeave
            live={canLeave}
            sessionType={sessionType}
            submitting={view.leaving === "submitting"}
            onLeave={() => {
              entrance.finish();
              void session.leave();
            }}
          />
        </header>
        <div
          className={`relative flex min-h-0 flex-1 flex-col gap-2 lg:grid lg:gap-3 ${
            transcriptOpen
              ? "lg:grid-cols-[minmax(0,1fr)_clamp(18rem,30%,27rem)]"
              : "lg:grid-cols-[minmax(0,1fr)_clamp(12rem,18%,16rem)]"
          }`}
        >
          <div className="contents lg:relative lg:flex lg:min-h-0 lg:min-w-0 lg:flex-col lg:rounded-2xl lg:border lg:border-white/15 lg:bg-neutral-900">
            <div
              aria-label={t("stage")}
              className="relative min-h-0 flex-1 overflow-hidden rounded-2xl lg:rounded-[inherit]"
            >
              {choosingRoom ? (
                <div aria-hidden className="absolute inset-0 bg-neutral-900" />
              ) : available ? (
                <InterviewerAvatar
                  executive={
                    executive
                      ? { entering: introducing, finish: entrance.finish }
                      : undefined
                  }
                  performance={performance}
                  onDirectorReady={onDirectorReady}
                  userId={userId}
                  session={details.data}
                  atmosphere="warm"
                  cameraView={cameraView}
                  viewResetSignal={reset}
                  onReadyChange={setSceneReady}
                  backgroundSrc={selectedBackground.image}
                  environment={environment}
                  onEnvironmentStatusChange={setSceneStatus}
                />
              ) : (
                <StudioBackdrop immersive src={selectedBackground.image} />
              )}
              {introducing && (
                <Button
                  type="button"
                  className="absolute right-4 top-4 z-20 rounded-full bg-black/65 text-white hover:bg-black/85"
                  onClick={entrance.finish}
                >
                  {t("skipIntro")}
                </Button>
              )}
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,#11131835_0%,transparent_25%,transparent_70%,#11131855_100%)]"
              />
            </div>
            {(details.isError || !validId) && (
              <div
                role="alert"
                className={`absolute inset-x-3 top-3 z-30 max-w-sm space-y-3 rounded-2xl p-4 text-sm ${roomGlass}`}
              >
                <p>{validId ? t("detailsError") : t("invalidLink")}</p>
                {validId && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      void details.refetch();
                    }}
                  >
                    <RotateCcw aria-hidden />
                    {t("retryInterviewer")}
                  </Button>
                )}
              </div>
            )}
            <RoomDock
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
                  {validId && !introducing && (
                    <RoomStatus
                      view={
                        endReason === view.endReason
                          ? view
                          : { ...view, endReason }
                      }
                      interviewId={interviewId}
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
                            onRetry={recording.retryUpload}
                            onGiveUp={recording.giveUp}
                          />
                        ) : undefined
                      }
                    />
                  )}
                </>
              }
              answer={
                validId && (
                  <RoomAnswer
                    view={view}
                    session={session}
                    microphone={microphone}
                  />
                )
              }
              microphone={microphone}
              transcriptOpen={transcriptOpen}
              onTranscriptToggle={() => setTranscriptOpen((value) => !value)}
              camera={camera}
              background={background}
              onBackgroundChange={(next) => {
                if (next !== background) entrance.finish();
                setBackground(next);
              }}
              sceneStatus={roomSceneStatus}
              cameraView={cameraView}
              onCameraViewChange={setCameraView}
              sceneReady={available && sceneReady}
              onReset={() => setReset((value) => value + 1)}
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
          </div>
          <div className="contents lg:relative lg:flex lg:min-h-0 lg:min-w-0 lg:flex-col lg:gap-3">
            {/* Keep the scroller measurable so it can follow new messages while hidden. */}
            <div
              id="room-transcript"
              data-open={transcriptOpen}
              inert={!transcriptOpen}
              aria-hidden={!transcriptOpen}
              className={`order-1 flex min-h-0 shrink-0 flex-col overflow-hidden rounded-2xl border border-white/15 bg-neutral-900 text-white [--glass-foreground:#fafafa] data-[open=false]:invisible data-[open=false]:absolute data-[open=false]:inset-x-0 data-[open=false]:top-0 data-[open=false]:h-32 lg:order-none lg:flex-1 ${expanded ? "max-lg:absolute max-lg:inset-x-0 max-lg:top-0 max-lg:bottom-20 max-lg:z-35" : "max-lg:h-32"}`}
            >
              <RoomTranscript
                entries={view.transcript}
                recruitment={sessionType === "recruitment"}
                expanded={expanded}
                onExpand={() => setExpanded((value) => !value)}
              />
            </div>
            <RoomSelfView
              camera={
                recordingOn
                  ? recordingSelfView(recording.recorder)
                  : camera.snapshot
              }
              hideOnMobile={transcriptOpen && expanded}
            />
          </div>
        </div>
      </section>
    </TooltipProvider>
  );
}
