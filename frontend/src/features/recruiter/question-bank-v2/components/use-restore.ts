"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { invalidateQuestionBankCaches } from "../api/invalidate";
import { bulkRestore, qbankKeys } from "../api/qbank2";
import type { BulkOutcome } from "../api/types";

type Item = { id: string; key: string; updated_at: string };

export type RestoreConflict = {
  existing: { id: string; content: string } | null;
};

// Restores through the core rules; a duplicate or a full bank is explained instead of failing silently.
export function useRestore(item: Item) {
  const t = useTranslations("qbank.archive");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [conflict, setConflict] = useState<RestoreConflict | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      bulkRestore([{ id: item.id, updated_at: item.updated_at }]),
    onSuccess: (res) => {
      const out: BulkOutcome | undefined = res.items[0];
      void invalidateQuestionBankCaches(cache, user.id, "items", {
        questionId: item.id,
      });
      void cache.invalidateQueries({
        queryKey: qbankKeys.detail(user.id, item.id),
      });
      void cache.invalidateQueries({
        queryKey: qbankKeys.detail(user.id, item.key),
      });
      if (out?.outcome === "restored") {
        gooeyToast.success(t("restoredToast", { key: item.key }));
      } else if (out?.outcome === "failed_duplicate_active") {
        setConflict({ existing: out.existing ?? null });
      } else if (out?.outcome === "failed_capacity") {
        gooeyToast.error(t("capacityFull"));
      } else if (out?.outcome === "failed_stale") {
        gooeyToast.error(t("stale"));
      } else {
        gooeyToast.error(out?.message ?? t("restoreFailed"));
      }
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  return {
    run: () => mutation.mutate(),
    pending: mutation.isPending,
    conflict,
    clearConflict: () => setConflict(null),
  };
}
