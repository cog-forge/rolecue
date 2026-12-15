"use client";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import type { InterviewSession } from "../session/interview-session";

/** Shown while the interviewer says the closing line: one tap stops it and lets the room open the report. */
export function RoomClosingSkip({ session }: { session: InterviewSession }) {
  const t = useTranslations("candidate.interviewRoom.closing");
  return (
    <Button
      type="button"
      variant="secondary"
      className="h-11 min-w-11 cursor-pointer rounded-xl"
      onClick={() => session.skipClosing()}
    >
      {t("skip")}
    </Button>
  );
}
