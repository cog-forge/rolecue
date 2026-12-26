"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { BarChart3 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getPerformance, qbankKeys } from "../api/qbank2";
import type { WorkItem } from "../api/types";

// Read-only interview statistics (spec WS-1B): is this question worth keeping? Aggregates only, no candidate data.
export function PerformanceCard({ item }: { item: WorkItem }) {
  const t = useTranslations("qbank.performance");
  const user = useSessionUser();
  const q = useQuery({
    queryKey: qbankKeys.performance(user.id, item.id),
    queryFn: () => getPerformance(item.id),
    staleTime: 60_000,
  });
  const p = q.data;
  const stat = (label: string, value: string) => (
    <div className="rounded-lg bg-muted/50 px-3 py-2">
      <div className="text-xl font-heading font-bold tabular-nums">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
  return (
    <section
      className="space-y-2 rounded-xl p-3 bg-muted"
      aria-labelledby="qb-perf-h"
    >
      <h3
        id="qb-perf-h"
        className="flex items-center gap-1.5 text-sm font-bold"
      >
        <BarChart3 className="size-4 text-brand-primary-ink" aria-hidden />
        {t("title")}
      </h3>
      {q.isLoading ? (
        <Skeleton className="h-14 w-full" />
      ) : !p || p.times_asked === 0 ? (
        <p className="text-sm text-muted-foreground">{t("none")}</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {stat(t("asked"), String(p.times_asked))}
          {stat(t("avg"), p.avg_score == null ? "-" : p.avg_score.toFixed(0))}
          {stat(
            t("skip"),
            p.skip_rate == null ? "-" : `${Math.round(p.skip_rate * 100)}%`,
          )}
        </div>
      )}
    </section>
  );
}
