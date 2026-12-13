"use client";
import { MessageCircleQuestion, Square } from "lucide-react";
import { useTranslations } from "next-intl";
import { Toolbar } from "radix-ui";
import { Button } from "@/components/ui/button";

/**
 * The reverse-question phase at the end of a session (KAN-416): the Candidate asks the interviewer questions by
 * voice or typing like an answer, and ends the phase with "No more questions". It replaces Skip, which a reverse
 * question does not have. The note says the questions are not scored (and, in recruitment, shared).
 */
export function RoomReverseDone({
  sessionType,
  disabled,
  onDone,
}: {
  sessionType: "practice" | "recruitment" | null;
  disabled: boolean;
  onDone: () => void;
}) {
  const t = useTranslations("candidate.interviewRoom.reverse");
  return (
    <>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs text-white/85">
        <MessageCircleQuestion aria-hidden className="size-3.5" />
        {t(sessionType === "recruitment" ? "noteRecruitment" : "notePractice")}
      </span>
      <Toolbar.Button asChild>
        <Button
          type="button"
          className="h-11 min-w-11 cursor-pointer rounded-xl"
          disabled={disabled}
          onClick={onDone}
        >
          <Square aria-hidden />
          <span>{t("done")}</span>
        </Button>
      </Toolbar.Button>
    </>
  );
}
