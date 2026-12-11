"use client";

import { useTranslations } from "next-intl";
import { LoaderCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CoreQuestion } from "../schemas/question-bank-schema";

export function DeleteQuestionDialog({
  question,
  pending,
  error,
  onCancel,
  onConfirm,
}: {
  question: CoreQuestion | null;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations("recruiter.questionBank.delete");
  const tCommon = useTranslations("common");
  return (
    <Dialog
      open={question !== null}
      onOpenChange={(open) => {
        if (!open && !pending) onCancel();
      }}
    >
      <DialogContent className="gap-5 p-6 sm:max-w-lg">
        <DialogHeader className="space-y-3">
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-destructive/12 text-destructive"
            >
              <Trash2 className="size-5" />
            </span>
            <DialogTitle className="text-lg font-semibold">
              {t("title")}
            </DialogTitle>
          </div>
          <DialogDescription className="rounded-lg border border-destructive/20 bg-muted/40 px-3.5 py-2.5 text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]">
            {t("description", { content: question?.content ?? "" })}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/8 px-3.5 py-2.5 text-sm text-destructive"
          >
            {error}
          </p>
        )}
        <DialogFooter className="gap-2.5 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="h-10 rounded-full px-5"
            disabled={pending}
            onClick={onCancel}
          >
            {tCommon("actions.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="h-10 rounded-full px-5"
            disabled={pending}
            aria-busy={pending}
            onClick={onConfirm}
          >
            {pending ? (
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden
              />
            ) : (
              <Trash2 className="size-4" aria-hidden />
            )}
            {pending ? t("pending") : t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
