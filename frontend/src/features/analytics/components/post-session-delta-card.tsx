"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/routes";
import { getInterviewDelta } from "../api/analytics";
import { useFormatters } from "@/lib/i18n/use-formatters";

// One decimal in the reader's locale ("7.5" / "7,5"), like the rest of the report (U21).
const oneDecimal = { minimumFractionDigits: 1, maximumFractionDigits: 1 };

interface PostSessionDeltaCardProps {
  interviewId: string;
}

function DeltaBadge({
  value,
  suffix = "",
  neutral = false,
}: {
  value: number | null;
  suffix?: string;
  neutral?: boolean;
}) {
  const fmt = useFormatters();
  if (value === null || Math.abs(value) < 0.05) return null;
  const positive = value > 0;
  return (
    <Badge
      variant="outline"
      className={
        neutral
          ? "gap-0.5 border-border bg-muted text-muted-foreground"
          : positive
            ? "gap-0.5 border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            : "gap-0.5 border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
      }
    >
      {positive ? (
        <ArrowUpRight className="size-3" aria-hidden />
      ) : (
        <ArrowDownRight className="size-3" aria-hidden />
      )}
      {positive ? "+" : ""}
      {Number.isInteger(value)
        ? fmt.number(value)
        : fmt.number(value, oneDecimal)}
      {suffix}
    </Badge>
  );
}

export function PostSessionDeltaCard({
  interviewId,
}: PostSessionDeltaCardProps) {
  const fmt = useFormatters();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["analytics", "interview-delta", interviewId],
    queryFn: () => getInterviewDelta(interviewId),
    retry: false,
  });

  if (
    isLoading ||
    isError ||
    !data ||
    typeof data.baseline_session_count !== "number"
  ) {
    return null;
  }

  const thinkingDeltaSec =
    typeof data.thinking_delta_ms === "number"
      ? data.thinking_delta_ms / 1000
      : null;

  return (
    <section className="space-y-4 rounded-2xl border border-primary/20 bg-primary/[0.03] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-primary uppercase">
            <Sparkles className="size-3.5" aria-hidden />
            Progress Since Previous Sessions
          </p>
          <p className="text-xs text-muted-foreground">
            {data.baseline_session_count > 0
              ? `Compared against your previous ${data.baseline_session_count} completed practice session(s).`
              : "First completed session for this role profile — this is your new baseline."}
          </p>
        </div>
        <Button asChild size="sm" variant="outline" className="gap-1.5">
          <Link href={routes.roleProfiles.detail(data.role_profile_id)}>
            View Full Insights
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-background p-3.5">
          <p className="text-[11px] text-muted-foreground">Overall Score</p>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-xl font-bold tabular-nums">
              {typeof data.current_score === "number"
                ? fmt.number(data.current_score, oneDecimal)
                : "—"}
            </span>
            <DeltaBadge value={data.score_delta ?? null} suffix=" pts" />
          </div>
          {typeof data.baseline_avg_score === "number" && (
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Prior avg: {fmt.number(data.baseline_avg_score, oneDecimal)}
            </p>
          )}
        </div>

        <div className="rounded-xl border bg-background p-3.5">
          <p className="text-[11px] text-muted-foreground">
            Median Thinking Time
          </p>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-xl font-bold tabular-nums">
              {typeof data.current_thinking_ms === "number"
                ? `${fmt.number(data.current_thinking_ms / 1000, oneDecimal)}s`
                : "—"}
            </span>
            <DeltaBadge value={thinkingDeltaSec} suffix="s" neutral />
          </div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Avg retakes: {fmt.number(data.current_avg_retakes ?? 0, oneDecimal)}
          </p>
        </div>

        <div className="rounded-xl border bg-background p-3.5">
          <p className="text-[11px] text-muted-foreground">Weekly Cadence</p>
          <div className="mt-1 flex items-center gap-2">
            <TrendingUp className="size-4 text-primary" aria-hidden />
            <span className="text-xl font-bold tabular-nums">
              {data.sessions_this_week}
              {data.weekly_target ? ` / ${data.weekly_target}` : ""}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Sessions completed in last 7 days
          </p>
        </div>
      </div>

      {data.metric_deltas.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {data.metric_deltas.map((m) => (
            <div
              key={m.metric_name}
              className="flex items-center gap-2 rounded-full border bg-background px-3 py-1 text-xs"
            >
              <span className="font-medium">{m.metric_name}:</span>
              <span className="font-semibold tabular-nums">
                {Math.round(m.current_score)}
              </span>
              <DeltaBadge value={m.delta} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
