"use client";
import { useTranslations } from "next-intl";
import { Toolbar } from "radix-ui";
import { Button } from "@/components/ui/button";

/**
 * Ends the reverse-question phase at the end of a session (KAN-416), where the Candidate asks the
 * interviewer questions by voice or typing like an answer. Such a question cannot be skipped.
 */
export function RoomReverseDone({
  disabled,
  onDone,
}: {
  disabled: boolean;
  onDone: () => void;
}) {
  const t = useTranslations("candidate.interviewRoom.reverse");
  return (
    <Toolbar.Button asChild>
      <Button
        type="button"
        variant="ghost"
        className="h-11 cursor-pointer px-4 text-(--rolecue-on-dark) hover:bg-white/12 hover:text-(--rolecue-on-dark)"
        disabled={disabled}
        onClick={onDone}
      >
        {t("done")}
      </Button>
    </Toolbar.Button>
  );
}
