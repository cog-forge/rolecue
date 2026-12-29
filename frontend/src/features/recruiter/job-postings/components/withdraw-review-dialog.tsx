"use client";

import { AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function WithdrawReviewDialog({
  open,
  pending = false,
  inconsistentQuestionCount = 0,
  onlyIfUncovered = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  pending?: boolean;
  inconsistentQuestionCount?: number;
  // A weight change withdraws the posting only when a metric is left without enough questions.
  onlyIfUncovered?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations("recruiter.postings.withdrawReviewDialog");
  const tCommon = useTranslations("common");

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && !pending && onCancel()}
    >
      <DialogContent className="gap-5 rounded-2xl border-tone-sun/25 p-6 sm:max-w-md">
        <DialogHeader className="gap-3">
          <div className="flex items-start gap-3.5">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-tone-sun-soft text-tone-sun ring-1 ring-tone-sun/25">
              <AlertTriangle className="size-5" aria-hidden />
            </div>
            <div className="space-y-1.5 text-left">
              <DialogTitle className=" leading-snug font-semibold">
                {t("title")}
              </DialogTitle>
              <DialogDescription className="text-sm leading-relaxed">
                {t(onlyIfUncovered ? "weights.description" : "description")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="space-y-1.5 rounded-xl border border-tone-sun/25 bg-tone-sun-soft px-3.5 py-2.5 text-xs leading-relaxed text-tone-sun">
          <p>{t(onlyIfUncovered ? "weights.statusNote" : "statusNote")}</p>
          {inconsistentQuestionCount > 0 && (
            <p className="font-medium">
              {t("inconsistentNote", { count: inconsistentQuestionCount })}
            </p>
          )}
        </div>
        <DialogFooter className="gap-2 pt-1 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            className="h-10 rounded-full px-5"
            onClick={onCancel}
          >
            {tCommon("actions.cancel")}
          </Button>
          <Button
            type="button"
            disabled={pending}
            className="h-10 rounded-full bg-tone-sun px-5 text-background shadow-none hover:bg-tone-sun/90"
            onClick={onConfirm}
          >
            {pending
              ? t("confirming")
              : t(onlyIfUncovered ? "weights.confirm" : "confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
