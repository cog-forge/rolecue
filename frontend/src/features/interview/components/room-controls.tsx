"use client";
import { Mic, MicOff, Video, VideoOff, LoaderCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Toolbar } from "radix-ui";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { useMicrophone } from "../audio/use-microphone";
import type { SessionRecorderSnapshot } from "../recording/session-recorder";
import type { useCamera } from "../video/use-camera";
import { RoomControlButton, roomGlass } from "./room-control-button";
import { RoomMore, type CameraView } from "./room-more";
import { microphoneMessage } from "@/features/interview-setup/lib/microphone-messages";

export function RoomDock({
  concealed,
  microphone,
  transcriptOpen,
  onTranscriptToggle,
  camera,
  cameraView,
  onCameraViewChange,
  sceneReady,
  onType,
  recordingCamera,
  answer,
  notices,
}: {
  concealed?: boolean;
  microphone: ReturnType<typeof useMicrophone>;
  transcriptOpen: boolean;
  onTranscriptToggle: () => void;
  camera: ReturnType<typeof useCamera>;
  cameraView: CameraView;
  onCameraViewChange: (view: CameraView) => void;
  sceneReady: boolean;
  /** Opens the editor for a typed answer; left out when there is none to give. */
  onType?: () => void;
  /** The bar's middle. It gets the place over the bar for the words that go with it. */
  answer?: (above: HTMLElement | null) => ReactNode;
  notices?: ReactNode;
  /** A recruitment room: the camera belongs to the recording and cannot be turned off. */
  recordingCamera?: {
    status: SessionRecorderSnapshot["status"];
    /** The interview is in progress, so a stopped camera can be turned back on. */
    live: boolean;
    onResume: () => void;
  };
}) {
  const t = useTranslations("candidate.interviewRoom.controls");
  const tPreflight = useTranslations("candidate.setup.preflight");
  const tRecording = useTranslations("candidate.interviewRoom.recording");
  const [above, setAbove] = useState<HTMLElement | null>(null);
  const state = microphone.snapshot;
  const active = state.stream !== null;
  const micLabel = state.requestPending
    ? t("micRequesting")
    : active
      ? state.muted
        ? t("micUnmute")
        : t("micMute")
      : state.error
        ? t("micRetry")
        : t("micEnable");
  const cameraLabel =
    camera.snapshot.status === "active"
      ? t("cameraOff")
      : camera.snapshot.status === "requesting"
        ? t("cameraCancel")
        : camera.snapshot.requestPending
          ? t("cameraWaiting")
          : camera.snapshot.error
            ? t("cameraRetry")
            : t("cameraOn");
  const micWarning = state.error?.message
    ? microphoneMessage(state.error.message, tPreflight)
    : state.readiness === "interrupted"
      ? t("micInterrupted")
      : null;
  const cameraWarning = recordingCamera
    ? null
    : camera.snapshot.code
      ? t(`cameraError.${camera.snapshot.code}`)
      : camera.snapshot.error;
  const warnings = [cameraWarning, micWarning].filter(
    (warning): warning is string => Boolean(warning),
  );
  return (
    <div
      inert={concealed}
      className={cn(
        "pointer-events-none absolute inset-x-3 bottom-3 z-40 mx-auto max-[26rem]:inset-x-2 flex max-w-2xl flex-col items-center gap-3 pb-[env(safe-area-inset-bottom)] *:pointer-events-auto motion-safe:transition-[opacity,translate] motion-safe:duration-300 lg:bottom-5",
        // The conversation takes the right side: stay clear of it.
        transcriptOpen && "lg:right-98",
        concealed && "translate-y-2 opacity-0",
      )}
    >
      <div className="flex max-h-[45dvh] w-full max-w-lg flex-col gap-2 overflow-y-auto overscroll-contain empty:hidden">
        {notices}
        {warnings.length > 0 && (
          <div
            role="alert"
            className={`space-y-2 rounded-2xl p-3 text-sm leading-relaxed ${roomGlass}`}
          >
            {warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        )}
      </div>
      <div ref={setAbove} className="grid w-full gap-3 empty:hidden" />
      <Toolbar.Root
        aria-label={t("toolbar")}
        className={`flex w-fit max-w-full items-center justify-center gap-1 rounded-full p-1.5 max-sm:w-full max-sm:justify-between max-sm:flex-wrap max-sm:gap-0.5 max-sm:rounded-[1.75rem] max-[26rem]:gap-0 max-[26rem]:p-1 ${roomGlass}`}
      >
        <div className="flex shrink-0 items-center gap-1 max-sm:gap-0.5 max-[26rem]:gap-0">
          <RoomControlButton
            icon={
              state.requestPending
                ? LoaderCircle
                : active && !state.muted
                  ? Mic
                  : MicOff
            }
            label={micLabel}
            disabled={state.requestPending}
            aria-pressed={active && !state.muted}
            className={
              active && !state.muted
                ? undefined
                : "bg-destructive text-white hover:bg-destructive/90 hover:text-white"
            }
            onClick={() => {
              if (active) microphone.setMuted(!state.muted);
              else if (state.error) void microphone.retry();
              else void microphone.start();
            }}
          />
          <span role="status" className="sr-only">
            {state.requestPending
              ? t("micStatus.allow")
              : state.error
                ? t("micStatus.error")
                : active
                  ? state.muted
                    ? t("micStatus.muted")
                    : t("micStatus.on")
                  : t("micStatus.off")}
          </span>
          {recordingCamera ? (
            <RoomControlButton
              icon={
                recordingCamera.status === "requesting"
                  ? LoaderCircle
                  : recordingCamera.status === "recording"
                    ? Video
                    : VideoOff
              }
              label={
                recordingCamera.status === "recording"
                  ? tRecording("camera.recording")
                  : recordingCamera.status === "requesting"
                    ? tRecording("camera.waiting")
                    : recordingCamera.live
                      ? tRecording("camera.resume")
                      : tRecording("indicatorStopped")
              }
              aria-pressed={recordingCamera.status === "recording"}
              disabled={
                recordingCamera.status === "recording" ||
                recordingCamera.status === "requesting" ||
                !recordingCamera.live
              }
              onClick={recordingCamera.onResume}
            />
          ) : (
            <RoomControlButton
              icon={
                camera.snapshot.status === "requesting"
                  ? LoaderCircle
                  : camera.snapshot.stream
                    ? Video
                    : VideoOff
              }
              label={cameraLabel}
              aria-pressed={camera.snapshot.stream !== null}
              disabled={
                camera.snapshot.requestPending &&
                camera.snapshot.status !== "requesting"
              }
              onClick={() => {
                if (
                  camera.snapshot.status === "active" ||
                  camera.snapshot.status === "requesting"
                )
                  camera.stop();
                else void camera.start();
              }}
            />
          )}
          <span
            aria-hidden
            className="mx-1 h-6 w-px bg-white/20 max-sm:hidden"
          />
        </div>
        {/* On a phone the answer and help buttons move to their own row when they do not fit. */}
        <div className="flex shrink-0 items-center justify-center gap-1 empty:hidden sm:mx-2 max-sm:min-w-0 max-sm:flex-1 max-sm:shrink max-sm:order-last max-sm:min-w-fit max-sm:basis-auto max-sm:gap-0.5 max-[26rem]:gap-0">
          {answer?.(above)}
        </div>
        <div className="flex shrink-0 items-center">
          <RoomMore
            microphone={microphone}
            cameraView={cameraView}
            onCameraViewChange={onCameraViewChange}
            sceneReady={sceneReady}
            transcriptOpen={transcriptOpen}
            onTranscriptToggle={onTranscriptToggle}
            onType={onType}
          />
        </div>
      </Toolbar.Root>
    </div>
  );
}
