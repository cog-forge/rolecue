"use client";
import {
  AudioLines,
  CircleStop,
  Loader2,
  MessageCircleQuestionMark,
  Repeat2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Toolbar } from "radix-ui";
import { Button } from "@/components/ui/button";
import { useInterviewerPlaybackStatus } from "../playback/interviewer-playback";
import type {
  InterviewSession,
  InterviewSessionView,
} from "../session/interview-session";
import { useVoiceInterruptToggle } from "../session/use-voice-interrupt";
import { RoomControlButton } from "./room-control-button";

/** Hear the open question again, or silence the interviewer (a nudge included). */
export function RoomSpeechControls({
  view,
  session,
}: {
  view: InterviewSessionView;
  session: InterviewSession;
}) {
  const t = useTranslations("candidate.interviewRoom.speech");
  const playback = useInterviewerPlaybackStatus();
  const voice = useVoiceInterruptToggle();
  const speaking =
    playback === "loading" ||
    playback === "playing" ||
    view.repeat !== "idle" ||
    view.nudge === "playing";
  // The model may take a few seconds: the button spins until the explanation arrives, then it is heard.
  const waiting = view.clarifying && view.repeat === "requested";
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
      {/* A reverse-question turn (KAN-416) is the interviewer's own reply: nothing to clarify. */}
      {openQuestion && view.turn?.kind !== "reverse" && (
        <RoomControlButton
          icon={waiting ? Loader2 : MessageCircleQuestionMark}
          label={t("clarify")}
          className={waiting ? "[&_svg]:animate-spin" : undefined}
          disabled={
            view.repeat !== "idle" ||
            view.sending ||
            view.canResend ||
            view.connection !== "connected"
          }
          onClick={() => session.clarifyQuestion()}
        />
      )}
      {voice?.offered && (
        <RoomControlButton
          icon={AudioLines}
          label={t("voiceInterrupt")}
          aria-pressed={voice.enabled}
          onClick={() => voice.setEnabled(!voice.enabled)}
        />
      )}
      {speaking && (
        // A word on it: an icon alone reads as the sound being off.
        <Toolbar.Button asChild>
          <Button
            type="button"
            className="h-11 min-w-11 rounded-xl"
            onClick={() => session.stopSpeaking()}
          >
            <CircleStop aria-hidden />
            {t("stop")}
          </Button>
        </Toolbar.Button>
      )}
    </>
  );
}
