"use client";
import {
  CircleStop,
  Lightbulb,
  Loader2,
  Repeat2,
  SkipForward,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Toolbar } from "radix-ui";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useInterviewerPlaybackStatus } from "../playback/interviewer-playback";
import type {
  InterviewSession,
  InterviewSessionView,
} from "../session/interview-session";
import { roomIconButton } from "./room-control-button";

function HelpIconButton({
  icon: Icon,
  label,
  tooltip = label,
  disabled,
  spinning = false,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  tooltip?: string;
  disabled?: boolean;
  spinning?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Toolbar.Button asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            aria-label={label}
            className={roomIconButton}
            onClick={onClick}
          >
            <Icon
              aria-hidden
              className={cn(
                "size-[45%]",
                spinning && "motion-safe:animate-spin",
              )}
              strokeWidth={1.6}
            />
          </Button>
        </Toolbar.Button>
      </TooltipTrigger>
      <TooltipContent
        className="motion-reduce:animate-none!"
        side="top"
        sideOffset={12}
      >
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

/** Everything to do with a question that is hard: hear it again, have it explained, or pass it. */
export function RoomHelp({
  view,
  session,
  onSkip,
}: {
  view: InterviewSessionView;
  session: InterviewSession;
  /** Left out when the question cannot be passed. */
  onSkip?: () => void;
}) {
  const t = useTranslations("candidate.interviewRoom");
  const open =
    view.turn !== null &&
    view.turn.kind !== "greeting" &&
    view.turn.position === view.position &&
    (view.phase === "INTERVIEWER_SPEAKING" || view.phase === "LISTENING");
  if (!open) return null;
  // The model may take a few seconds: the button spins until the explanation arrives, then it is heard.
  const waiting = view.clarifying && view.repeat === "requested";
  const busy =
    view.repeat !== "idle" ||
    view.sending ||
    view.canResend ||
    view.connection !== "connected";
  const clarifyTooltip =
    view.clarifyStatus === "exhausted"
      ? t("speech.clarifyExhausted")
      : view.clarifyStatus === "failed"
        ? `${t("speech.clarify")} — ${t("speech.clarifyFailed")}`
        : view.clarifyRemaining !== null && view.clarifyRemaining > 0
          ? `${t("speech.clarify")} (${t("speech.clarifyRemaining", { count: view.clarifyRemaining })})`
          : t("speech.clarify");
  return (
    <>
      <HelpIconButton
        icon={Repeat2}
        label={t("speech.repeat")}
        disabled={busy}
        onClick={() => session.repeatQuestion()}
      />
      {/* No Explain for a reverse-question turn (the interviewer's own reply) or in recruitment. */}
      {view.turn?.kind !== "reverse" && view.sessionType !== "recruitment" && (
        <HelpIconButton
          icon={waiting ? Loader2 : Lightbulb}
          label={t("speech.clarify")}
          tooltip={clarifyTooltip}
          disabled={busy || view.clarifyStatus === "exhausted"}
          spinning={waiting}
          onClick={() => session.clarifyQuestion()}
        />
      )}
      {onSkip && (
        <HelpIconButton
          icon={SkipForward}
          label={t("skip.action")}
          disabled={busy || view.phase !== "LISTENING"}
          onClick={onSkip}
        />
      )}
    </>
  );
}

/** Silences the interviewer, a nudge included. */
export function RoomStop({
  view,
  session,
}: {
  view: InterviewSessionView;
  session: InterviewSession;
}) {
  const t = useTranslations("candidate.interviewRoom.speech");
  const playback = useInterviewerPlaybackStatus();
  const speaking =
    playback === "loading" ||
    playback === "playing" ||
    view.repeat !== "idle" ||
    view.nudge === "playing";
  if (!speaking) return null;
  return (
    // A word on it: an icon alone reads as the sound being off.
    <Toolbar.Button asChild>
      <Button
        type="button"
        variant="ghost"
        className="h-11 cursor-pointer px-4 text-(--rolecue-on-dark) hover:bg-white/12 hover:text-(--rolecue-on-dark)"
        onClick={() => session.stopSpeaking()}
      >
        <CircleStop aria-hidden />
        {t("stop")}
      </Button>
    </Toolbar.Button>
  );
}
