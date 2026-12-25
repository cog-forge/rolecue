"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Coins, Gauge } from "lucide-react";
import { SectionHeading } from "@/components/ui/section-heading";
import { StatTile } from "@/components/ui/stat-tile";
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
      <div className="rounded-3xl bg-card p-6 shadow-card ring-1 ring-border/70">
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
    <section className="space-y-5 rounded-3xl bg-card p-6 shadow-card ring-1 ring-border/70">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading icon={Gauge} title="Account Usage" />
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
        <div className="grid gap-x-8 gap-y-4 md:grid-cols-[repeat(auto-fit,minmax(16rem,1fr))]">
          {data.quotas.map((q) => {
            const pct =
              q.limit > 0
                ? Math.min(100, Math.round((q.used / q.limit) * 100))
                : 0;
            return (
              <div key={q.key} className="space-y-2">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">{q.label}</span>
                  <span className="font-medium tabular-nums">
                    {q.used} / {q.limit}
                  </span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-secondary dark:bg-muted">
                  <div
                    className={`h-full rounded-full ${
                      pct >= 90
                        ? "bg-destructive"
                        : pct >= 75
                          ? "bg-chart-3"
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
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile
            label="Practice Sessions"
            value={
              <>
                {data.candidate.practice_sessions_completed} /{" "}
                {data.candidate.practice_sessions_total}
              </>
            }
          />
          <StatTile
            label="Questions Answered"
            value={data.candidate.questions_answered}
          />
          <StatTile label="Spoken Time" value={spokenTime} />
          <StatTile
            label="Active Days"
            value={`${data.candidate.active_days_in_window}d`}
          />
        </dl>
      )}

      {data.recruiter && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile
            label="Applications"
            value={data.recruiter.applications_in_window}
          />
          <StatTile
            label="Interviews Used"
            value={data.recruiter.interviews_consumed_in_window}
          />
          <StatTile
            label="Qualified"
            value={data.recruiter.qualified_in_window}
          />
          <StatTile
            label={
              <span className="inline-flex items-center gap-1">
                <Coins className="size-3 text-tone-sun" aria-hidden />
                Coins / Qualified
              </span>
            }
            value={
              <>
                {data.recruiter.coins_per_qualified !== null
                  ? `${Math.round(data.recruiter.coins_per_qualified)}c`
                  : "—"}
              </>
            }
          />
        </dl>
      )}
    </section>
  );
}
