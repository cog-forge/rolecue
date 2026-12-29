"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Gauge } from "lucide-react";
import { CoinIcon } from "@/components/icons/coin-icon";
import { SectionHeading } from "@/components/ui/section-heading";
import { StatTile } from "@/components/ui/stat-tile";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { lastDays, rangeInstants } from "@/lib/date-range";
import { cn } from "@/lib/utils";
import { getAccountUsage } from "../api/analytics";

// The API reads at most a year at a time.
const MAX_DAYS = 365;
// The quotas that have a name in the catalog; another one shows the name the API sent.
const quotas = [
  "daily_ai_actions",
  "active_job_postings",
  "reusable_question_bank",
] as const;

export function AccountUsageCard() {
  const t = useTranslations("common.usage");
  const [range, setRange] = useState(() => lastDays(30));
  const { data, isLoading, isError, isPlaceholderData } = useQuery({
    queryKey: ["analytics", "account-usage", range],
    queryFn: ({ signal }) => {
      const { from, to } = rangeInstants(range);
      if (!from || !to) throw new Error("Usage needs both ends of a period");
      return getAccountUsage({ from, to }, signal);
    },
    // The figures of the last period stay until the next ones are here, so the card keeps its size.
    placeholderData: keepPreviousData,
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
      ? t("seconds", { seconds: speakingSeconds })
      : t("minutes", {
          minutes: Math.floor(speakingSeconds / 60),
          seconds: speakingSeconds % 60,
        });

  const figures = cn(
    "grid grid-cols-2 gap-3 transition-opacity duration-(--duration-fast) sm:grid-cols-4",
    isPlaceholderData && "opacity-60",
  );

  return (
    <section
      aria-busy={isPlaceholderData}
      className="space-y-5 rounded-3xl bg-card p-6 shadow-card ring-1 ring-border/70"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading icon={Gauge} title={t("title")} />
        <DateRangePicker
          label={t("period")}
          value={range}
          onChange={setRange}
          allowAll={false}
          maxDays={MAX_DAYS}
        />
      </div>

      {/* Quota Utilization Bars */}
      {data.quotas.length > 0 && (
        <div className="grid gap-x-8 gap-y-4 md:grid-cols-[repeat(auto-fit,minmax(16rem,1fr))]">
          {data.quotas.map((q) => {
            const quota = quotas.find((key) => key === q.key);
            const pct =
              q.limit > 0
                ? Math.min(100, Math.round((q.used / q.limit) * 100))
                : 0;
            return (
              <div key={q.key} className="space-y-2">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">
                    {quota ? t(`quotas.${quota}`) : q.label}
                  </span>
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
        <dl className={figures}>
          <StatTile
            label={t("sessions")}
            value={
              <>
                {data.candidate.practice_sessions_completed} /{" "}
                {data.candidate.practice_sessions_total}
              </>
            }
          />
          <StatTile
            label={t("questions")}
            value={data.candidate.questions_answered}
          />
          <StatTile label={t("spoken")} value={spokenTime} />
          <StatTile
            label={t("days")}
            value={data.candidate.active_days_in_window}
          />
        </dl>
      )}

      {data.recruiter && (
        <dl className={figures}>
          <StatTile
            label={t("applications")}
            value={data.recruiter.applications_in_window}
          />
          <StatTile
            label={t("interviews")}
            value={data.recruiter.interviews_consumed_in_window}
          />
          <StatTile
            label={t("qualified")}
            value={data.recruiter.qualified_in_window}
          />
          <StatTile
            label={
              <span className="inline-flex items-center gap-1">
                <CoinIcon className="size-3" />
                {t("perQualified")}
              </span>
            }
            value={
              <>
                {data.recruiter.coins_per_qualified !== null
                  ? Math.round(data.recruiter.coins_per_qualified)
                  : "—"}
              </>
            }
          />
        </dl>
      )}
    </section>
  );
}
