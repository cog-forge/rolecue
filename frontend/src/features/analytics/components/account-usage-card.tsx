"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Activity, Coins, Gauge } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getAccountUsage } from "../api/analytics";

function formatDateInput(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function presetDates(days: number): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to);
  from.setDate(to.getDate() - (days - 1));
  return { from: formatDateInput(from), to: formatDateInput(to) };
}

export interface AccountUsageCardProps {
  className?: string;
  /** Hide the role-specific 4-tile activity summary (and time-range controls when only quotas remain). */
  hideSummary?: boolean;
}

export function AccountUsageCard({
  className,
  hideSummary = false,
}: AccountUsageCardProps = {}) {
  const [presetDays, setPresetDays] = useState<number | null>(30);
  const [range, setRange] = useState(() => presetDates(30));
  const today = formatDateInput(new Date());

  const queryParams =
    presetDays !== null
      ? { windowDays: presetDays }
      : { from: range.from, to: range.to };

  const { data, isLoading, isError } = useQuery({
    queryKey: ["analytics", "account-usage", queryParams],
    queryFn: () => getAccountUsage(queryParams),
    placeholderData: keepPreviousData,
  });

  if (isLoading) {
    return (
      <div className={cn("rounded-2xl border bg-card p-5", className)}>
        <div className="h-4 w-40 animate-pulse rounded bg-muted" />
        <div className="mt-3 h-16 animate-pulse rounded-xl bg-muted/60" />
      </div>
    );
  }

  if (isError || !data || !Array.isArray(data.quotas)) {
    return null;
  }

  // Rounded to whole minutes, a few spoken answers would read as "0 min".
  const speakingSeconds = data.candidate
    ? Math.round(data.candidate.total_speaking_ms / 1000)
    : 0;
  const spokenTime =
    speakingSeconds < 60
      ? `${speakingSeconds} sec`
      : `${Math.floor(speakingSeconds / 60)} min ${speakingSeconds % 60} sec`;

  return (
    <section
      className={cn(
        "space-y-4 rounded-2xl border bg-card p-5",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="size-4 text-primary" aria-hidden />
          <h2 className="text-lg font-semibold tracking-tight">
            {hideSummary
              ? "Account Usage"
              : data.from && data.to
                ? `Account Usage (${data.from} – ${data.to})`
                : `Account Usage (Last ${data.window_days} Days)`}
          </h2>
        </div>
        {!hideSummary && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                aria-label="From date"
                value={range.from}
                max={range.to || today}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  if (!nextFrom) return;
                  setPresetDays(null);
                  setRange((prev) => ({
                    from: nextFrom,
                    to: prev.to && prev.to < nextFrom ? nextFrom : prev.to,
                  }));
                }}
                className="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <span className="text-muted-foreground" aria-hidden>
                →
              </span>
              <input
                type="date"
                aria-label="To date"
                value={range.to}
                min={range.from}
                max={today}
                onChange={(e) => {
                  const nextTo = e.target.value;
                  if (!nextTo) return;
                  setPresetDays(null);
                  setRange((prev) => ({
                    from: prev.from && prev.from > nextTo ? nextTo : prev.from,
                    to: nextTo,
                  }));
                }}
                className="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            <div className="flex items-center gap-1">
              {[7, 30, 90].map((d) => (
                <Button
                  key={d}
                  size="sm"
                  variant={presetDays === d ? "default" : "outline"}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => {
                    setPresetDays(d);
                    setRange(presetDates(d));
                  }}
                >
                  {d}d
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Quota Utilization Bars */}
      {data.quotas.length > 0 && (
        <div className="space-y-2.5">
          {data.quotas.map((q) => {
            const pct =
              q.limit > 0
                ? Math.min(100, Math.round((q.used / q.limit) * 100))
                : 0;
            return (
              <div key={q.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Gauge className="size-3.5" aria-hidden />
                    {q.label}
                  </span>
                  <span className="font-medium tabular-nums">
                    {q.used} / {q.limit}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full ${
                      pct >= 90
                        ? "bg-rose-500"
                        : pct >= 75
                          ? "bg-amber-500"
                          : "bg-primary"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Role-specific Activity Summary */}
      {!hideSummary && data.candidate && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs">
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-muted-foreground">Practice Sessions</p>
            <p className="mt-1 text-base font-bold tabular-nums">
              {data.candidate.practice_sessions_completed} /{" "}
              {data.candidate.practice_sessions_total}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-muted-foreground">Questions Answered</p>
            <p className="mt-1 text-base font-bold tabular-nums">
              {data.candidate.questions_answered}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-muted-foreground">Spoken Time</p>
            <p className="mt-1 text-base font-bold tabular-nums">
              {spokenTime}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-muted-foreground">Active Days</p>
            <p className="mt-1 text-base font-bold tabular-nums">
              {data.candidate.active_days_in_window}d
            </p>
          </div>
        </div>
      )}

      {!hideSummary && data.recruiter && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs">
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-muted-foreground">Applications</p>
            <p className="mt-1 text-base font-bold tabular-nums">
              {data.recruiter.applications_in_window}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-muted-foreground">Interviews Used</p>
            <p className="mt-1 text-base font-bold tabular-nums">
              {data.recruiter.interviews_consumed_in_window}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-muted-foreground">Qualified</p>
            <p className="mt-1 text-base font-bold tabular-nums">
              {data.recruiter.qualified_in_window}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="flex items-center gap-1 text-muted-foreground">
              <Coins className="size-3 text-amber-500" aria-hidden />
              Coins / Qualified
            </p>
            <p className="mt-1 text-base font-bold tabular-nums">
              {data.recruiter.coins_per_qualified !== null
                ? `${Math.round(data.recruiter.coins_per_qualified)}c`
                : "—"}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
