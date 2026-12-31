"use client";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { roomGlass } from "./room-control-button";

const TAIL = 240;

/** What the interviewer asks, what they add to it, and the Candidate's words while they speak. */
export function RoomSubtitle({
  question,
  aside,
  caption,
}: {
  question?: string;
  /** A clarification, a nudge or a word about a device. It never replaces the question. */
  aside?: ReactNode;
  /** What the browser hears (KAN-418). Not the answer: the draft is. */
  caption?: string;
}) {
  const t = useTranslations("candidate.interviewRoom");
  if (!question && !aside && !caption) return null;
  return (
    <div
      className={cn(
        "mx-auto grid max-h-[34svh] w-fit max-w-full gap-2 overflow-y-auto rounded-3xl px-5 py-3.5 text-center",
        roomGlass,
      )}
    >
      {question && (
        <p className="text-base leading-snug font-semibold text-balance md:text-lg">
          {question}
        </p>
      )}
      {aside}
      {caption && (
        // Not live for screen readers: the words change constantly; the draft is what gets announced.
        <p
          aria-label={t("liveCaption.label")}
          aria-live="off"
          className="text-sm leading-relaxed text-pretty text-white/75"
        >
          {/* The browser's own guess, often wrong: say so, so it is not read as what will be sent. */}
          <span className="mr-2 text-xs uppercase opacity-70">
            {t("liveCaption.draft")}
          </span>
          {caption.length > TAIL ? `…${caption.slice(-TAIL)}` : caption}
        </p>
      )}
    </div>
  );
}
