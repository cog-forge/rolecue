"use client";
import {
  CircleHelp,
  CircleStop,
  Lightbulb,
  Loader2,
  Repeat2,
  SkipForward,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Toolbar } from "radix-ui";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useInterviewerPlaybackStatus } from "../playback/interviewer-playback";
import type {
  InterviewSession,
  InterviewSessionView,
} from "../session/interview-session";
import { roomGlass, roomIconButton } from "./room-control-button";

const item =
  "min-h-11 cursor-pointer gap-3 rounded-xl px-3 text-sm text-(--rolecue-on-dark) focus:bg-white/12 focus:text-(--rolecue-on-dark) [&_svg]:text-(--rolecue-on-dark-muted)";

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
  const Icon = waiting ? Loader2 : CircleHelp;
  return (
    <DropdownMenu>
      <Toolbar.Button asChild>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(roomIconButton, "data-[state=open]:bg-white/15")}
            aria-label={t("speech.help")}
            title={t("speech.help")}
          >
            <Icon
              aria-hidden
              className={cn(
                "size-[45%]",
                waiting && "motion-safe:animate-spin",
              )}
              strokeWidth={1.6}
            />
          </Button>
        </DropdownMenuTrigger>
      </Toolbar.Button>
      <DropdownMenuContent
        side="top"
        sideOffset={14}
        collisionPadding={12}
        className={cn("w-60 rounded-2xl p-1.5", roomGlass)}
      >
        <DropdownMenuItem
          className={item}
          disabled={busy}
          onSelect={() => session.repeatQuestion()}
        >
          <Repeat2 aria-hidden />
          {t("speech.repeat")}
        </DropdownMenuItem>
        {/* A reverse-question turn (KAN-416) is the interviewer's own reply: nothing to clarify. */}
        {view.turn?.kind !== "reverse" && (
          <DropdownMenuItem
            className={cn(item, "flex-col items-start gap-0.5 py-2")}
            disabled={busy || view.clarifyStatus === "exhausted"}
            onSelect={() => session.clarifyQuestion()}
          >
            <span className="flex items-center gap-3">
              <Lightbulb aria-hidden />
              <span>
                {t("speech.clarify")}
                {view.clarifyStatus !== "exhausted" &&
                view.clarifyRemaining !== null &&
                view.clarifyRemaining > 0
                  ? ` (${t("speech.clarifyRemaining", { count: view.clarifyRemaining })})`
                  : null}
              </span>
            </span>
            {view.clarifyStatus === "exhausted" && (
              <span className="ps-7 text-xs text-(--rolecue-on-dark-muted)">
                {t("speech.clarifyExhausted")}
              </span>
            )}
            {view.clarifyStatus === "failed" && (
              <span className="ps-7 text-xs text-amber-200">
                {t("speech.clarifyFailed")}
              </span>
            )}
          </DropdownMenuItem>
        )}
        {onSkip && (
          <DropdownMenuItem
            className={item}
            disabled={busy || view.phase !== "LISTENING"}
            onSelect={onSkip}
          >
            <SkipForward aria-hidden />
            {t("skip.action")}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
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
