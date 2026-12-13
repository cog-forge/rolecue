"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { invalidateQuestionBankCaches } from "../api/invalidate";
import { bulkArchive, bulkRestore, qbankKeys } from "../api/qbank2";
import { useBankOptions } from "../hooks/use-bank-options";
import { dotStyle } from "../utils/colors";

const NO_REASON = "__none__";

type Target = { id: string; key: string; updated_at: string };

// Archive with an optional reason (feeds analytics) and an 8 second Undo (spec §8).
export function ArchiveDialog({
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
  const t = useTranslations("qbank.archive");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const bank = useBankOptions();
  const [reason, setReason] = useState<string>(NO_REASON);
  const [note, setNote] = useState("");

  const refresh = () => {
    void invalidateQuestionBankCaches(
      cache,
      user.id,
      "items",
      items.length === 1 ? { questionId: items[0].id } : undefined,
    );
    for (const item of items) {
      void cache.invalidateQueries({
        queryKey: qbankKeys.detail(user.id, item.id),
      });
      void cache.invalidateQueries({
        queryKey: qbankKeys.detail(user.id, item.key),
      });
    }
  };

  const run = useMutation({
    mutationFn: () =>
      bulkArchive(
        items.map((i) => ({ id: i.id, updated_at: i.updated_at })),
        reason === NO_REASON ? undefined : reason,
        note.trim() || undefined,
      ),
    onSuccess: (res) => {
      const done = res.items.filter((o) => o.outcome === "archived");
      const failed = res.items.length - done.length;
      refresh();
      onOpenChange(false);
      setReason(NO_REASON);
      setNote("");
      onDone?.();
      if (done.length > 0) {
        gooeyToast.success(t("archivedToast", { count: done.length }), {
          duration: 8000,
          description:
            failed > 0 ? t("someFailed", { count: failed }) : undefined,
          action: {
            label: t("undo"),
            onClick: () => {
              bulkRestore(
                done.map((d) => ({ id: d.id, updated_at: d.updated_at })),
              )
                .then(() => refresh())
                .catch((e) => gooeyToast.error(errorMessage(e)));
            },
          },
        });
      } else {
        gooeyToast.error(t("noneArchived"));
      }
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title", { count: items.length })}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="qb-archive-reason">{t("reason")}</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger id="qb-archive-reason">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_REASON}>{t("noReason")}</SelectItem>
                {bank.pickable("archive_reason").map((o) => (
                  <SelectItem key={o.key} value={o.key}>
                    <span className="flex items-center gap-2">
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={dotStyle(o.color)}
                        aria-hidden
                      />
                      {bank.nameOf(o)}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="qb-archive-note">{t("note")}</Label>
            <Textarea
              id="qb-archive-note"
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button
            onClick={() => run.mutate()}
            disabled={run.isPending || items.length === 0}
          >
            {t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
