"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Coins, Gauge } from "lucide-react";
import { Input } from "@/components/ui/input";
import { getAccountUsage } from "../api/analytics";

const DAY_MS = 86_400_000;
const MAX_DAYS = 365;
const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const daysAgo = (n: number) => new Date(startOfToday() - n * DAY_MS);
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function AccountUsageCard() {
  const [from, setFrom] = useState(() => dayKey(daysAgo(29)));
  // The API counts back from now, so the range always ends today; the start day sets the length.
  const windowDays = Math.min(
    MAX_DAYS,
    Math.max(
      1,
      Math.round(
        (startOfToday() - new Date(`${from}T00:00:00`).getTime()) / DAY_MS,
      ) + 1,
    ),
  );
  const { data, isLoading, isError } = useQuery({
    queryKey: ["analytics", "account-usage", windowDays],
    queryFn: () => getAccountUsage(windowDays),
  });

  if (isLoading) {
    return (
      <div className="rounded-2xl border bg-card p-5">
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
    <section className="space-y-4 rounded-2xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="size-4 text-primary" aria-hidden />
          <h2 className="text-lg font-semibold tracking-tight">
            Account Usage
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <label className="flex items-center gap-1.5">
            From
            <Input
              type="date"
              value={from}
              min={dayKey(daysAgo(MAX_DAYS - 1))}
              max={dayKey(daysAgo(0))}
              onChange={(e) => e.target.value && setFrom(e.target.value)}
              className="h-8 w-36 text-xs"
            />
          </label>
          <span className="flex items-center gap-1.5">
            to <span className="font-medium text-foreground">Today</span>
          </span>
        </div>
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
      {data.candidate && (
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

      {data.recruiter && (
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
