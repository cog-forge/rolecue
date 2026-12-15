"use client";

import { useEffect, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { LiquidDots } from "@/components/amicro/liquid-dots";
import { Button } from "@/components/ui/button";
import { getAllTransactions } from "../api/wallet";
import { transactionsCSV } from "../lib/transactions-csv";

export function WalletCsvExport({
  userId,
  disabled,
}: {
  userId: string;
  disabled: boolean;
}) {
  const t = useTranslations("candidate.billing.transactions");
  const describe = useTranslations("candidate.billing.describe");
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  const download = useMutation({
    mutationFn: async (controller: AbortController) => {
      const { signal } = controller;
      try {
        const transactions = await getAllTransactions(signal);
        signal.throwIfAborted();
        const csv = transactionsCSV(transactions, userId, t, describe);
        const file = new Blob([csv], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(file);
        const link = document.createElement("a");
        link.href = url;
        link.download = "rolecue-transactions.csv";
        document.body.append(link);
        try {
          link.click();
        } finally {
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
      } finally {
        request.current = null;
      }
    },
  });

  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="outline"
        className="h-11 gap-2 bg-card px-3"
        aria-label={download.isPending ? undefined : t("csv.exportAll")}
        title={t("csv.exportAll")}
        aria-busy={download.isPending}
        disabled={disabled || download.isPending}
        onClick={() => {
          if (request.current) return;
          request.current = new AbortController();
          download.mutate(request.current);
        }}
      >
        {download.isPending ? <LiquidDots /> : <Download aria-hidden="true" />}
        {download.isPending ? t("csv.exporting") : t("csv.export")}
      </Button>
      {download.isError && (
        <p role="alert" className="max-w-56 text-xs text-destructive">
          {t("csv.error")}
        </p>
      )}
    </div>
  );
}
