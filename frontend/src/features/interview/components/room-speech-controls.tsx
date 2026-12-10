"use client";
import { Repeat2, VolumeX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useInterviewerPlaybackStatus } from "../playback/interviewer-playback";
import type {
  InterviewSession,
  InterviewSessionView,
} from "../session/interview-session";
import { RoomControlButton } from "./room-control-button";

/** Hear the open question again, or silence the interviewer. */
export function RoomSpeechControls({
  view,
  session,
}: {
  view: InterviewSessionView;
  session: InterviewSession;
}) {
  const t = useTranslations("candidate.interviewRoom.speech");
  const playback = useInterviewerPlaybackStatus();
  const speaking =
    playback === "loading" || playback === "playing" || view.repeat !== "idle";
  const openQuestion =
    view.turn !== null &&
    view.turn.kind !== "greeting" &&
    view.turn.position === view.position &&
    (view.phase === "INTERVIEWER_SPEAKING" || view.phase === "LISTENING");
  return (
    <>
      {openQuestion && (
        <RoomControlButton
          icon={Repeat2}
          label={t("repeat")}
          disabled={
            view.repeat !== "idle" ||
            view.sending ||
            view.canResend ||
            view.connection !== "connected"
          }
          onClick={() => session.repeatQuestion()}
        />
      )}
      {speaking && (
        <RoomControlButton
          icon={VolumeX}
          label={t("stop")}
          onClick={() => session.stopSpeaking()}
        />
      )}
    </>
  );
}
