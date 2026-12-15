"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Coins, Cpu, DollarSign } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getAdminAccountUsage } from "../api/analytics";

interface AdminAccountUsageCardProps {
  userId: string;
}

export function AdminAccountUsageCard({ userId }: AdminAccountUsageCardProps) {
  const [windowDays, setWindowDays] = useState(30);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin", "account-usage", userId, windowDays],
    queryFn: () => getAdminAccountUsage(userId, windowDays),
  });

  if (isLoading) {
    return (
      <div className="rounded-xl border bg-card p-5">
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
      <div className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
        Could not load account usage telemetry.
      </div>
    );
  }

  return (
    <div className="space-y-5 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Activity className="size-4 text-primary" aria-hidden />
          <h3 className="text-sm font-semibold">
            Per-Account Usage &amp; AI Cost Attribution
          </h3>
          <Badge variant="outline" className="capitalize">
            {data.plan_tier}
          </Badge>
        </div>
        <div className="flex items-center gap-1.5">
          {[7, 30, 90].map((d) => (
            <Button
              key={d}
              size="sm"
              variant={windowDays === d ? "default" : "outline"}
              onClick={() => setWindowDays(d)}
            >
              {d}d
            </Button>
          ))}
        </div>
      </div>

      {/* Financial & AI Cost KPIs */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-lg border bg-muted/25 p-3.5">
          <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <DollarSign className="size-3.5 text-emerald-500" aria-hidden />
            Billed AI Cost ({windowDays}d)
          </p>
          <p className="mt-1 text-lg font-bold tabular-nums">
            ${Number(data.billed_cost_usd_in_window || 0).toFixed(4)}
          </p>
          <p className="text-[11px] text-muted-foreground">
            All-time: ${Number(data.all_time_billed_cost_usd || 0).toFixed(4)}
            {(data.unpriced_calls_in_window ?? 0) > 0 && (
              <span className="text-amber-600 dark:text-amber-400">
                {" "}
                · {data.unpriced_calls_in_window} unpriced ({windowDays}d)
              </span>
            )}
          </p>
        </div>
        <div className="rounded-lg border bg-muted/25 p-3.5">
          <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Cpu className="size-3.5 text-sky-500" aria-hidden />
            AI Calls ({windowDays}d)
          </p>
          <p className="mt-1 text-lg font-bold tabular-nums">
            {data.billed_calls_in_window} billed
          </p>
          <p className="text-[11px] text-muted-foreground">
            {data.actor_calls_in_window} triggered by user
          </p>
        </div>
        <div className="rounded-lg border bg-muted/25 p-3.5">
          <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Coins className="size-3.5 text-amber-500" aria-hidden />
            Coins Spent ({windowDays}d)
          </p>
          <p className="mt-1 text-lg font-bold tabular-nums">
            {data.coins_spent_in_window}
          </p>
        </div>
        <div className="rounded-lg border bg-muted/25 p-3.5">
          <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Coins className="size-3.5 text-emerald-500" aria-hidden />
            Coins Deposited ({windowDays}d)
          </p>
          <p className="mt-1 text-lg font-bold tabular-nums">
            {data.coins_deposited_in_window}
          </p>
        </div>
      </div>

      {/* Quotas */}
      {data.quotas.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Live Quotas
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
        <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Billed AI Calls by Task ({windowDays}d)
        </h4>
        {data.by_task.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No billed AI calls recorded in this window.
          </p>
        ) : (
          <div className="divide-y rounded-lg border text-xs">
            {data.by_task.map((t) => (
              <div
                key={t.task}
                className="flex items-center justify-between gap-3 px-3.5 py-2 tabular-nums"
              >
                <span className="font-mono font-medium">{t.task}</span>
                <div className="flex items-center gap-4">
                  <span className="text-muted-foreground">
                    {t.calls} calls ({t.succeeded} ok / {t.failed} fail)
                  </span>
                  <span className="font-semibold">
                    ${Number(t.cost_usd || 0).toFixed(4)}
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
