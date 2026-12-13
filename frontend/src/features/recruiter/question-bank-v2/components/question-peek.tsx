"use client";

import { useTranslations } from "next-intl";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { QuestionDetail } from "./question-detail";

// Edit a saved question without leaving the current task (list, import popup, posting view).
export function QuestionPeek({ questionRef, onClose }: { questionRef: string | null; onClose: () => void }) {
  const t = useTranslations("qbank.detail");
  return (
    <Sheet open={!!questionRef} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:w-[min(60rem,90vw)] sm:max-w-none">
        <SheetHeader>
          <SheetTitle>{t("peekTitle")}</SheetTitle>
          <SheetDescription className="sr-only">{t("peekDescription")}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">{questionRef && <QuestionDetail questionRef={questionRef} mode="peek" onClose={onClose} />}</div>
      </SheetContent>
    </Sheet>
  );
}
