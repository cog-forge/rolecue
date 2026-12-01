"use client";
import {
  Mic,
  MicOff,
  MessageSquare,
  Video,
  VideoOff,
  LoaderCircle,
} from "lucide-react";
import type { ReactNode } from "react";
import { Toolbar } from "radix-ui";
import { useTranslations } from "next-intl";
import { AIVoiceInput } from "@/components/ui/ai-voice-input";
import { useMicrophone } from "../audio/use-microphone";
import type { SessionRecorderSnapshot } from "../recording/session-recorder";
import type { useCamera } from "../video/use-camera";
import { RoomControlButton, roomGlass } from "./room-control-button";
import { RoomBackgroundPicker } from "./room-background-picker";
import { RoomAudioSettings, type CameraView } from "./room-audio-settings";
import type { RoomBackgroundId } from "./room-backgrounds";
import type { EnvironmentStatus } from "@/components/avatar-viewer/environment/environment-state";

export function RoomDock({
  microphone,
  transcriptOpen,
  onTranscriptToggle,
  camera,
  background,
  onBackgroundChange,
  sceneStatus,
  cameraView,
  onCameraViewChange,
  sceneReady,
  onReset,
  recordingCamera,
  answer,
  notices,
}: {
  microphone: ReturnType<typeof useMicrophone>;
  transcriptOpen: boolean;
  onTranscriptToggle: () => void;
  camera: ReturnType<typeof useCamera>;
  background: RoomBackgroundId;
  onBackgroundChange: (id: RoomBackgroundId) => void;
  sceneStatus: EnvironmentStatus;
  cameraView: CameraView;
  onCameraViewChange: (view: CameraView) => void;
  sceneReady: boolean;
  onReset: () => void;
  answer?: ReactNode;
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
  const tRecording = useTranslations("candidate.interviewRoom.recording");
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
  const micWarning =
    state.error?.message ??
    (state.readiness === "interrupted" ? t("micInterrupted") : null);
  const warnings = [
    recordingCamera ? null : camera.snapshot.error,
    micWarning,
  ].filter((warning): warning is string => Boolean(warning));
  return (
    <div className="relative z-40 order-3 flex shrink-0 justify-center lg:absolute lg:inset-x-3 lg:bottom-3">
      <div className="absolute inset-x-0 bottom-full mx-auto mb-2 flex max-h-[45dvh] w-full max-w-[520px] flex-col gap-2 overflow-y-auto overscroll-contain empty:hidden">
        {notices}
        {warnings.length > 0 && (
          <div
            role="alert"
            className={`space-y-2 rounded-xl p-3 text-xs leading-relaxed ${roomGlass}`}
          >
            {warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        )}
      </div>
      <Toolbar.Root
        aria-label={t("toolbar")}
        className={`flex w-fit max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl p-1.5 md:gap-x-3 ${roomGlass}`}
      >
        <div className="flex max-w-full flex-wrap items-center justify-center gap-1">
          <RoomControlButton
            icon={MessageSquare}
            label={transcriptOpen ? t("hideTranscript") : t("showTranscript")}
            aria-pressed={transcriptOpen}
            aria-controls="room-transcript"
            onClick={onTranscriptToggle}
          />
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
            onClick={() => {
              if (active) microphone.setMuted(!state.muted);
              else if (state.error) void microphone.retry();
              else void microphone.start();
            }}
          />
          <div className="sr-only gap-1 sm:not-sr-only sm:flex sm:w-18 sm:shrink-0 sm:flex-col sm:items-center">
            <AIVoiceInput
              active={state.readiness === "ready"}
              level={state.level}
            />
            <span
              role="status"
              className="text-[9px] whitespace-nowrap text-white/65"
            >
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
          </div>
          <RoomBackgroundPicker
            value={background}
            onChange={onBackgroundChange}
            sceneStatus={sceneStatus}
          />
          <RoomAudioSettings
            microphone={microphone}
            cameraView={cameraView}
            onCameraViewChange={onCameraViewChange}
            sceneReady={sceneReady}
            onReset={onReset}
          />
        </div>
        {answer}
      </Toolbar.Root>
    </div>
  );
}
