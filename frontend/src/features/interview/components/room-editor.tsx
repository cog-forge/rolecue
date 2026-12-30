"use client";
import { useId, useRef } from "react";
import { PencilLine } from "lucide-react";
import { useTranslations } from "next-intl";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { MAX_ANSWER_TEXT_LENGTH } from "../transport/protocol";
import { roomGlass } from "./room-control-button";

/**
 * The Candidate's own words on their way to the interviewer: what speech-to-text heard, or an answer they
 * type. Both are plain text that can be changed right here.
 */
export function RoomEditor({
  question,
  value,
  onChange,
  onSend,
  disabled,
  unsure = false,
  typing = false,
}: {
  /** What is being answered. Left out while the conversation shows it. */
  question?: string;
  value: string;
  onChange: (text: string) => void;
  /** Ctrl or Cmd with Enter. */
  onSend: () => void;
  disabled: boolean;
  /** Speech-to-text was not sure about some words. */
  unsure?: boolean;
  /** Written from nothing, so the caret goes there at once. */
  typing?: boolean;
}) {
  const t = useTranslations("candidate.interviewRoom");
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const left = MAX_ANSWER_TEXT_LENGTH - value.length;
  return (
    <div
      className={cn(
        "group relative w-full cursor-text rounded-3xl transition-colors focus-within:border-white/45",
        roomGlass,
        unsure && "border-amber-200/50",
      )}
      onClick={() => field.current?.focus()}
    >
      {question && (
        <p className="line-clamp-2 px-5 pt-4 text-sm leading-snug text-(--rolecue-on-dark-muted)">
          {question}
        </p>
      )}
      <label htmlFor={id} className="sr-only">
        {t("answer.textLabel")}
      </label>
      <Textarea
        ref={field}
        id={id}
        value={value}
        autoFocus={typing}
        readOnly={disabled}
        maxLength={MAX_ANSWER_TEXT_LENGTH}
        placeholder={typing ? t("answer.textPlaceholder") : undefined}
        aria-describedby={unsure ? `${id}-unsure` : undefined}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          if (event.shiftKey && !(event.ctrlKey || event.metaKey)) return;
          event.preventDefault();
          if (
            disabled ||
            event.nativeEvent.isComposing ||
            event.repeat ||
            !value.trim()
          )
            return;
          onSend();
        }}
        className="field-sizing-content max-h-[30svh] min-h-12 resize-none rounded-3xl border-0 bg-transparent pt-3 pb-4 pr-12 pl-5 text-base leading-relaxed text-(--rolecue-on-dark) shadow-none caret-white selection:bg-white/25 placeholder:text-(--rolecue-on-dark-muted) focus-visible:ring-0 md:text-base dark:bg-transparent"
      />
      <PencilLine
        aria-hidden
        className={cn(
          "pointer-events-none absolute right-5 bottom-5 size-4 transition-opacity group-focus-within:opacity-0",
          unsure ? "text-amber-200" : "text-white/60",
        )}
      />
      {unsure && (
        <p id={`${id}-unsure`} role="status" className="sr-only">
          {t("draft.unsure")}
        </p>
      )}
      {left < 500 && (
        <p className="px-5 pb-3 text-right text-xs text-(--rolecue-on-dark-muted) tabular-nums">
          {t("answer.textHint", {
            count: value.length,
            max: MAX_ANSWER_TEXT_LENGTH,
          })}
        </p>
      )}
    </div>
  );
}
