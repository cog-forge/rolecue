"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/routes";
import { getInterviewDelta } from "../api/analytics";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { IconTile } from "@/components/ui/icon-tile";
import { StatTile } from "@/components/ui/stat-tile";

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
            ? "gap-0.5 border-tone-mint/25 bg-tone-mint-soft text-tone-mint"
            : "gap-0.5 border-tone-sun/25 bg-tone-sun-soft text-tone-sun"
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
    <section className="space-y-5 rounded-3xl bg-card p-5 shadow-card ring-1 ring-border/70 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <IconTile icon={TrendingUp} tone="mint" />
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-xl leading-tight font-bold">
              Progress Since Previous Sessions
            </h2>
            <p className="text-sm text-muted-foreground">
              {data.baseline_session_count > 0
                ? `Compared against your previous ${data.baseline_session_count} completed practice session(s).`
                : "First completed session for this role profile — this is your new baseline."}
            </p>
          </div>
        </div>
        <Button asChild size="sm" variant="outline" className="gap-1.5">
          <Link href={routes.roleProfiles.detail(data.role_profile_id)}>
            View Full Insights
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </Button>
      </div>

      <dl className="grid gap-3 sm:grid-cols-3">
        <StatTile
          label="Overall Score"
          value={
            typeof data.current_score === "number"
              ? fmt.number(data.current_score, oneDecimal)
              : "—"
          }
          aside={<DeltaBadge value={data.score_delta ?? null} suffix=" pts" />}
          note={
            typeof data.baseline_avg_score === "number"
              ? `Prior avg: ${fmt.number(data.baseline_avg_score, oneDecimal)}`
              : undefined
          }
        />
        <StatTile
          label="Median Thinking Time"
          value={
            typeof data.current_thinking_ms === "number"
              ? `${fmt.number(data.current_thinking_ms / 1000, oneDecimal)}s`
              : "—"
          }
          aside={<DeltaBadge value={thinkingDeltaSec} suffix="s" neutral />}
          note={`Avg retakes: ${fmt.number(data.current_avg_retakes ?? 0, oneDecimal)}`}
        />
        <StatTile
          label="Weekly Cadence"
          value={`${data.sessions_this_week}${data.weekly_target ? ` / ${data.weekly_target}` : ""}`}
          note="Sessions completed in last 7 days"
        />
      </dl>

      {data.metric_deltas.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {data.metric_deltas.map((m) => (
            <div
              key={m.metric_name}
              className="flex items-center gap-2 rounded-full bg-muted py-1 ps-3 pe-1.5 text-xs"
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
