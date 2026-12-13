"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Coins, DollarSign, Layers } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getAdminUnitEconomics } from "../api/analytics";

export function AdminUnitEconomicsPanel() {
  const [windowDays, setWindowDays] = useState(30);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin", "unit-economics", windowDays],
    queryFn: () => getAdminUnitEconomics(windowDays),
  });

  if (isLoading) {
    return (
      <div className="space-y-4 rounded-xl border bg-card p-5">
        <div className="h-5 w-48 animate-pulse rounded bg-muted" />
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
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
    !data.by_interview_type ||
    !Array.isArray(data.by_plan_tier)
  ) {
    return null;
  }

  const practice = data.by_interview_type.practice;
  const recruitment = data.by_interview_type.recruitment;

  return (
    <section className="space-y-5 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <DollarSign className="size-4 text-primary" aria-hidden />
          <h3 className="text-sm font-semibold">
            Unit Economics &amp; Margin Watch
          </h3>
        </div>
        <div className="flex items-center gap-1.5">
          {[7, 30, 90].map((d) => (
            <Button
              key={d}
              size="sm"
              variant={windowDays === d ? "default" : "outline"}
              className="h-7 px-2.5 text-xs"
              onClick={() => setWindowDays(d)}
            >
              {d}d
            </Button>
          ))}
        </div>
      </div>

      {/* 3 Core Unit Cost KPIs */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border bg-muted/20 p-3.5">
          <p className="text-[11px] text-muted-foreground">
            Practice Avg AI Cost
          </p>
          <p className="mt-1 text-lg font-bold tabular-nums">
            ${practice ? Number(practice.avg_ai_cost_usd).toFixed(4) : "0.0000"}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {practice?.sessions ?? 0} sessions · Total $
            {practice
              ? Number(practice.total_ai_cost_usd).toFixed(4)
              : "0.0000"}
            {(practice?.unpriced_calls ?? 0) > 0 && (
              <span className="text-amber-600 dark:text-amber-400">
                {" "}
                · {practice?.unpriced_calls} unpriced
              </span>
            )}
          </p>
        </div>
        <div className="rounded-lg border bg-muted/20 p-3.5">
          <p className="text-[11px] text-muted-foreground">
            Recruitment Avg AI Cost
          </p>
          <p className="mt-1 text-lg font-bold tabular-nums">
            $
            {recruitment
              ? Number(recruitment.avg_ai_cost_usd).toFixed(4)
              : "0.0000"}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {recruitment?.sessions ?? 0} sessions · Total $
            {recruitment
              ? Number(recruitment.total_ai_cost_usd).toFixed(4)
              : "0.0000"}
            {(recruitment?.unpriced_calls ?? 0) > 0 && (
              <span className="text-amber-600 dark:text-amber-400">
                {" "}
                · {recruitment?.unpriced_calls} unpriced
              </span>
            )}
          </p>
        </div>
        <div className="rounded-lg border bg-muted/20 p-3.5">
          <p className="text-[11px] text-muted-foreground">
            Non-Interview AI Cost (JD/Bank/Advice)
          </p>
          <p className="mt-1 text-lg font-bold tabular-nums">
            ${Number(data.non_interview_ai_cost_usd || 0).toFixed(4)}
          </p>
          <p className="text-[11px] text-muted-foreground">
            Overhead not directly tied to an interview
            {(data.non_interview_unpriced_calls ?? 0) > 0 && (
              <span className="text-amber-600 dark:text-amber-400">
                {" "}
                · {data.non_interview_unpriced_calls} unpriced
              </span>
            )}
          </p>
        </div>
      </div>

      {/* By Plan Tier */}
      {data.by_plan_tier.length > 0 && (
        <div className="space-y-2">
          <h4 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <Layers className="size-3.5" aria-hidden />
            AI Cost vs Coins Spent by Plan Tier ({windowDays}d)
          </h4>
          <div className="divide-y rounded-lg border text-xs">
            {data.by_plan_tier.map((row) => (
              <div
                key={`${row.plan_tier}-${row.role}`}
                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 tabular-nums"
              >
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="capitalize">
                    {row.plan_tier}
                  </Badge>
                  <span className="capitalize font-medium">{row.role}</span>
                  <span className="text-muted-foreground">
                    ({row.active_accounts} accounts)
                  </span>
                </div>
                <div className="flex items-center gap-4">
                  <span className="flex items-center gap-1 text-muted-foreground">
                    <Coins className="size-3 text-amber-500" aria-hidden />
                    {row.coins_spent}c
                  </span>
                  <span className="font-semibold">
                    ${Number(row.total_ai_cost_usd).toFixed(4)}
                  </span>
                  <span className="text-muted-foreground">
                    {row.usd_per_100_coins
                      ? `$${Number(row.usd_per_100_coins).toFixed(3)} / 100c`
                      : "—"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Top High-Cost / Low-Efficiency Accounts */}
      {Array.isArray(data.top_inefficient_accounts) &&
        data.top_inefficient_accounts.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Top High-Cost / Low-Efficiency Accounts (≥ $0.05)
            </h4>
            <div className="divide-y rounded-lg border text-xs">
              {data.top_inefficient_accounts.map((acc) => (
                <div
                  key={acc.user_id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 tabular-nums"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {acc.name || acc.email}{" "}
                      <span className="text-muted-foreground capitalize">
                        ({acc.role} · {acc.plan_tier})
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span>{acc.coins_spent}c spent</span>
                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                      ${Number(acc.total_ai_cost_usd).toFixed(4)}
                    </span>
                    <Button
                      asChild
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                    >
                      <Link href={`/admin/users/${acc.user_id}`}>
                        Inspect
                        <ArrowRight className="ml-1 size-3" aria-hidden />
                      </Link>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
    </section>
  );
}
