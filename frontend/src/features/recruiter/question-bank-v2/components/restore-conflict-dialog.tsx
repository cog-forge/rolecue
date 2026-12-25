"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { invalidateQuestionBankCaches } from "../api/invalidate";
import { qbankKeys, restoreAsVariant } from "../api/qbank2";
import type { WorkItem } from "../api/types";
import type { RestoreConflict } from "./use-restore";

// Spec §8: an active question already has this text. Compare, keep archived, or restore as a variant.
export function RestoreConflictDialog({
  state,
  item,
  onClose,
}: {
  state: RestoreConflict | null;
  item: Pick<WorkItem, "id" | "key" | "content">;
  onClose: () => void;
}) {
  const t = useTranslations("qbank.restoreConflict");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [text, setText] = useState(item.content);

  const variant = useMutation({
    mutationFn: () => restoreAsVariant(item.id, text),
    onSuccess: () => {
      void invalidateQuestionBankCaches(cache, user.id, "items", {
        questionId: item.id,
      });
      void cache.invalidateQueries({
        queryKey: qbankKeys.detail(user.id, item.id),
      });
      void cache.invalidateQueries({
        queryKey: qbankKeys.detail(user.id, item.key),
      });
      gooeyToast.success(t("done", { key: item.key }));
      onClose();
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <section className="space-y-1.5">
            <h3 className="text-sm font-bold">{t("active")}</h3>
            <p className="rounded-md border bg-muted/40 p-2.5 text-sm">
              {state?.existing?.content ?? t("unknown")}
            </p>
          </section>
          <section className="space-y-1.5">
            <h3 className="text-sm font-bold">
              {t("archived", { key: item.key })}
            </h3>
            <Textarea
              rows={5}
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label={t("variantText")}
            />
            <p className="text-xs text-muted-foreground">{t("variantHint")}</p>
          </section>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("keepArchived")}
          </Button>
          <Button
            onClick={() => variant.mutate()}
            disabled={
              variant.isPending ||
              text.trim() === item.content.trim() ||
              !text.trim()
            }
          >
            {t("restoreVariant")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
