"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { Activity, Cpu, DollarSign } from "lucide-react";
import { CoinIcon } from "@/components/icons/coin-icon";
import { Button } from "@/components/ui/button";
import { getAdminAccountUsage } from "../api/analytics";

interface AdminAccountUsageCardProps {
  userId: string;
}

export function AdminAccountUsageCard({ userId }: AdminAccountUsageCardProps) {
  const t = useTranslations("admin.analytics.accountUsage");
  const [windowDays, setWindowDays] = useState(30);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin", "account-usage", userId, windowDays],
    queryFn: () => getAdminAccountUsage(userId, windowDays),
  });

  if (isLoading) {
    return (
      <div className="rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5">
        <div className="h-5 w-44 animate-pulse rounded bg-muted" />
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-20 animate-pulse rounded-lg bg-muted/60"
            />
          ))}
        </div>
      </div>
    );
  }

  if (
    isError ||
    !data ||
    !Array.isArray(data.quotas) ||
    !Array.isArray(data.by_task)
  ) {
    return (
      <div className="rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5 text-sm text-muted-foreground">
        {t("loadError")}
      </div>
    );
  }

  return (
    <div className="space-y-5 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Activity className="size-4 text-primary" aria-hidden />
          <h3 className="text-lg font-bold">{t("title")}</h3>
        </div>
        <div className="flex items-center gap-1.5">
          {[7, 30, 90].map((d) => (
            <Button
              key={d}
              size="sm"
              variant={windowDays === d ? "default" : "outline"}
              onClick={() => setWindowDays(d)}
            >
              {t("windowDays", { days: d })}
            </Button>
          ))}
        </div>
      </div>

      {/* Financial & AI Cost KPIs */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl bg-muted p-3.5">
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <DollarSign className="size-3.5 text-tone-mint" aria-hidden />
            {t("billedCost", { days: windowDays })}
          </p>
          <p className="mt-1 text-xl font-heading font-bold tabular-nums">
            ${Number(data.billed_cost_usd_in_window || 0).toFixed(4)}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("allTime", {
              amount: Number(data.all_time_billed_cost_usd || 0).toFixed(4),
            })}
            {(data.unpriced_calls_in_window ?? 0) > 0 && (
              <span className="text-tone-sun">
                {t("unpricedInWindow", {
                  count: data.unpriced_calls_in_window ?? 0,
                  days: windowDays,
                })}
              </span>
            )}
          </p>
        </div>
        <div className="rounded-xl bg-muted p-3.5">
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Cpu className="size-3.5 text-tone-sky" aria-hidden />
            {t("aiCalls", { days: windowDays })}
          </p>
          <p className="mt-1 text-xl font-heading font-bold tabular-nums">
            {t("billedCount", { count: data.billed_calls_in_window })}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("triggeredByUser", { count: data.actor_calls_in_window })}
          </p>
        </div>
        <div className="rounded-xl bg-muted p-3.5">
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <CoinIcon className="size-3.5" />
            {t("coinsSpent", { days: windowDays })}
          </p>
          <p className="mt-1 text-xl font-heading font-bold tabular-nums">
            {data.coins_spent_in_window}
          </p>
        </div>
        <div className="rounded-xl bg-muted p-3.5">
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <CoinIcon className="size-3.5" />
            {t("coinsDeposited", { days: windowDays })}
          </p>
          <p className="mt-1 text-xl font-heading font-bold tabular-nums">
            {data.coins_deposited_in_window}
          </p>
        </div>
      </div>

      {/* Quotas */}
      {data.quotas.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-foreground">
            {t("liveQuotas")}
          </h4>
          <div className="grid gap-3 sm:grid-cols-3">
            {data.quotas.map((q) => {
              const pct =
                q.limit > 0
                  ? Math.min(100, Math.round((q.used / q.limit) * 100))
                  : 0;
              return (
                <div key={q.key} className="rounded-lg border p-3 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{q.label}</span>
                    <span className="font-semibold tabular-nums">
                      {q.used} / {q.limit}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Breakdown by AI Task */}
      <div className="space-y-2">
        <h4 className="text-sm font-semibold text-foreground">
          {t("byTaskTitle", { days: windowDays })}
        </h4>
        {data.by_task.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("byTaskEmpty")}</p>
        ) : (
          <div className="divide-y rounded-lg border text-xs">
            {data.by_task.map((tItem) => (
              <div
                key={tItem.task}
                className="flex items-center justify-between gap-3 px-3.5 py-2 tabular-nums"
              >
                <span className="font-mono font-medium">{tItem.task}</span>
                <div className="flex items-center gap-4">
                  <span className="text-muted-foreground">
                    {t("taskCallsSummary", {
                      calls: tItem.calls,
                      succeeded: tItem.succeeded,
                      failed: tItem.failed,
                    })}
                  </span>
                  <span className="font-semibold">
                    ${Number(tItem.cost_usd || 0).toFixed(4)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
