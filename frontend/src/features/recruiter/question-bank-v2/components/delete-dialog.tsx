"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { invalidateQuestionBankCaches } from "../api/invalidate";
import { deleteQuestion } from "../api/qbank2";

type Target = { id: string; key: string };

// Deleting is permanent, so it always asks first and says what stays behind.
export function DeleteQuestionDialog({
  open,
  onOpenChange,
  items,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: Target[];
  onDone?: () => void;
}) {
  const t = useTranslations("qbank.delete");
  const tCommon = useTranslations("common");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();

  const run = useMutation({
    mutationFn: async () => {
      const results = await Promise.allSettled(
        items.map((i) => deleteQuestion(i.id)),
      );
      const failed = results.filter((r) => r.status === "rejected");
      if (failed.length === results.length) throw failed[0].reason;
      return { deleted: results.length - failed.length, failed: failed.length };
    },
    onSuccess: ({ deleted, failed }) => {
      void invalidateQuestionBankCaches(cache, user.id, "items");
      onOpenChange(false);
      onDone?.();
      gooeyToast.success(t("deletedToast", { count: deleted }), {
        description:
          failed > 0 ? t("someFailed", { count: failed }) : undefined,
      });
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!run.isPending) onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title", { count: items.length })}</DialogTitle>
          <DialogDescription>
            {items.length === 1
              ? t("descriptionOne", { key: items[0].key })
              : t("descriptionMany", { count: items.length })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="outline"
            className="cursor-pointer"
            disabled={run.isPending}
            onClick={() => onOpenChange(false)}
          >
            {tCommon("actions.cancel")}
          </Button>
          <Button
            variant="destructive"
            className="cursor-pointer font-semibold"
            onClick={() => run.mutate()}
            disabled={run.isPending || items.length === 0}
            aria-busy={run.isPending}
          >
            {run.isPending && (
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden
              />
            )}
            {t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
