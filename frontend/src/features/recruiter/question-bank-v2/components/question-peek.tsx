"use client";

import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MotionPresenceSwap } from "@/components/motion";
import { QuestionDetail } from "./question-detail";

// A question opens as a centred popup (like a Jira issue) so people keep their place in the list.
export function QuestionPeek({
  questionRef,
  onClose,
}: {
  questionRef: string | null;
  onClose: () => void;
}) {
  const t = useTranslations("qbank.detail");
  return (
    <Dialog open={!!questionRef} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        closeClassName="rounded-full bg-rose-500/15 text-rose-600 hover:bg-rose-600 hover:text-white dark:text-rose-300"
        className="flex h-[min(54rem,94dvh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{t("peekTitle")}</DialogTitle>
          <DialogDescription>{t("peekDescription")}</DialogDescription>
        </DialogHeader>
        {questionRef && (
          <MotionPresenceSwap
            swapKey={questionRef}
            className="flex min-h-0 flex-1 flex-col"
            y={4}
          >
            <QuestionDetail
              questionRef={questionRef}
              mode="peek"
              onClose={onClose}
            />
          </MotionPresenceSwap>
        )}
      </DialogContent>
    </Dialog>
  );
}
