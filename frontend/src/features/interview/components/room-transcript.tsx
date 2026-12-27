"use client";
import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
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
  onClose,
  entries = [],
  recruitment = false,
}: {
  onClose: () => void;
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
      <header className="flex shrink-0 items-center justify-between gap-3 py-2 pr-2 pl-5">
        <h2 className="text-base font-semibold">{t("title")}</h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("close")}
          title={t("close")}
          onClick={onClose}
          className="size-11 cursor-pointer rounded-full text-(--rolecue-on-dark) hover:bg-white/12 hover:text-(--rolecue-on-dark)"
        >
          <X aria-hidden />
        </Button>
      </header>
      <MessageScroller
        aria-label={t("title")}
        className="h-auto min-h-0 flex-1 [--foreground:var(--rolecue-on-dark)] [--muted-foreground:var(--rolecue-on-dark-muted)]"
        messages={messages}
        renderMessage={renderMessage}
        emptyState={
          <p className="px-1 py-4 text-xs leading-relaxed text-(--rolecue-on-dark-muted)">
            {t("empty")}
          </p>
        }
      />
      {recruitment && (
        <footer className="shrink-0 border-t border-white/10 px-5 py-3 text-xs leading-relaxed text-(--rolecue-on-dark-muted)">
          {t("footerRecruitment")}
        </footer>
      )}
    </>
  );
}
