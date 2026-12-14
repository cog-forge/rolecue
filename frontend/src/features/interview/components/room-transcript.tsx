"use client";
import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, ChevronUp, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  MessageScroller,
  type MessageScrollerMessage,
} from "@/components/ui/message-scroller";
import {
  GlassMessage,
  GlassMessageContent,
} from "@/components/ui/glass-message";

import type { TranscriptEntry } from "../session/interview-session";

export type { TranscriptEntry };
/** Only real runtime captions: question text, and the Candidate's own transcripts from answer.accepted.
 * A recruitment room shows them too, with a note that the answers are shared with the Recruiter only.
 */
export function RoomTranscript({
  expanded,
  onExpand,
  entries = [],
  recruitment = false,
}: {
  expanded: boolean;
  onExpand: () => void;
  entries?: readonly TranscriptEntry[];
  recruitment?: boolean;
}) {
  const t = useTranslations("candidate.interviewRoom.transcript");
  const messages = useMemo(
    () =>
      entries.map((entry) => ({
        id: entry.id,
        from:
          entry.speaker === "interviewer"
            ? ("assistant" as const)
            : ("user" as const),
        content: entry.text,
      })),
    [entries],
  );
  const renderMessage = (message: MessageScrollerMessage) => {
    const entry = entries.find((entry) => entry.id === message.id);
    return (
      <GlassMessage
        from={message.from === "user" ? "user" : "assistant"}
        name={message.from === "user" ? t("you") : t("interviewer")}
        footer={entry?.partial ? t("transcribing") : undefined}
        className="text-white"
      >
        <GlassMessageContent
          blur={12}
          refraction={4}
          dispersion={0}
          specular={0.1}
          tint={
            message.from === "user"
              ? "color-mix(in oklab, var(--brand-primary) 35%, transparent)"
              : "rgb(255 255 255 / 10%)"
          }
          className="max-w-full text-sm leading-relaxed [--glass-enter-scale:0.98] [--glass-enter-y:4px]"
        >
          {message.content}
        </GlassMessageContent>
      </GlassMessage>
    );
  };
  return (
    <>
      <header className="flex shrink-0 items-center gap-3 border-b border-white/10 px-4 py-1 lg:px-5 lg:py-4">
        <span className="flex size-9 items-center justify-center rounded-full border border-white/10 bg-white/5">
          <MessageSquare
            aria-hidden
            className="size-4 text-white/75"
            strokeWidth={1.5}
          />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-medium">{t("title")}</h2>
          <p className="mt-1 text-xs text-(--rolecue-on-dark-muted)">
            {t("subtitle")}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={expanded ? t("reduce") : t("expand")}
          title={expanded ? t("reduce") : t("expand")}
          aria-expanded={expanded}
          onClick={onExpand}
          className="size-11 cursor-pointer rounded-full text-(--rolecue-on-dark-muted) hover:bg-white/10 hover:text-(--rolecue-on-dark) lg:hidden"
        >
          {expanded ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
        </Button>
      </header>
      <MessageScroller
        aria-label={t("title")}
        className={`h-auto min-h-0 flex-1 [--foreground:var(--rolecue-on-dark)] [--muted-foreground:var(--rolecue-on-dark-muted)] ${expanded ? "" : "max-lg:[&_[data-slot=message-scroller-viewport]]:py-2"}`}
        messages={messages}
        renderMessage={renderMessage}
        emptyState={
          <p className="px-1 py-4 text-xs leading-relaxed text-(--rolecue-on-dark-muted)">
            {t("empty")}
          </p>
        }
      />
      <footer
        className={`shrink-0 border-t border-white/10 px-5 py-3 text-xs leading-relaxed text-(--rolecue-on-dark-muted) ${expanded ? "" : "max-lg:hidden"}`}
      >
        {recruitment ? t("footerRecruitment") : t("footer")}
      </footer>
    </>
  );
}
