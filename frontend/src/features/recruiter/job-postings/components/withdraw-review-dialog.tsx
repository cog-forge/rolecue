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
  onCancel,
  onConfirm,
}: {
  open: boolean;
  pending?: boolean;
  inconsistentQuestionCount?: number;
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
      <DialogContent className="gap-5 rounded-2xl border-amber-500/30 p-6 sm:max-w-md">
        <DialogHeader className="gap-3">
          <div className="flex items-start gap-3.5">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 ring-1 ring-amber-500/30 dark:text-amber-300">
              <AlertTriangle className="size-5" aria-hidden />
            </div>
            <div className="space-y-1.5 text-left">
              <DialogTitle className="text-base leading-snug font-semibold">
                {t("title")}
              </DialogTitle>
              <DialogDescription className="text-sm leading-relaxed">
                {t("description")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="space-y-1.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
          <p>{t("statusNote")}</p>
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
            className="h-10 rounded-full bg-amber-600 px-5 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400"
            onClick={onConfirm}
          >
            {pending ? t("confirming") : t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
