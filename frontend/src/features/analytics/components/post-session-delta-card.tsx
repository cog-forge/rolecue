"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/routes";
import { subjectTone } from "@/lib/tone";
import { useInterviewDelta } from "../hooks/use-interview-delta";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { IconTile } from "@/components/ui/icon-tile";
import { StatTile } from "@/components/ui/stat-tile";

// One decimal in the reader's locale ("7.5" / "7,5"), like the rest of the report (U21).
const oneDecimal = { minimumFractionDigits: 1, maximumFractionDigits: 1 };

export function DeltaBadge({
  value,
  neutral = false,
}: {
  value: number | null;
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
    </Badge>
  );
}

/** How this session went next to the ones before it. Nothing to compare with means nothing to show. */
export function PostSessionDeltaCard({ interviewId }: { interviewId: string }) {
  const t = useTranslations("candidate.report.delta");
  const fmt = useFormatters();
  const { data } = useInterviewDelta(interviewId);
  if (!data?.baseline_session_count) return null;
  const signed = (value: number) =>
    fmt.number(value, { ...oneDecimal, signDisplay: "exceptZero" });
  return (
    <section
      aria-labelledby="session-delta-title"
      className="space-y-4 rounded-3xl bg-card p-5 shadow-card ring-1 ring-border/70 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <IconTile icon={TrendingUp} tone={subjectTone.score} />
          <h2
            id="session-delta-title"
            className="text-xl leading-tight font-bold"
          >
            {t("title")}
          </h2>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link href={routes.roleProfiles.detail(data.role_profile_id)}>
            {t("more")}
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      </div>
      <dl className="grid gap-3 sm:grid-cols-3">
        {typeof data.score_delta === "number" && (
          <StatTile
            label={t("score")}
            value={
              <span
                className={
                  data.score_delta > 0
                    ? "text-tone-mint"
                    : data.score_delta < 0
                      ? "text-tone-sun"
                      : undefined
                }
              >
                {t("points", { value: signed(data.score_delta) })}
              </span>
            }
          />
        )}
        {typeof data.current_thinking_ms === "number" && (
          <StatTile
            label={t("thinking")}
            value={t("seconds", {
              value: fmt.number(data.current_thinking_ms / 1000, oneDecimal),
            })}
            aside={
              <DeltaBadge
                value={
                  typeof data.thinking_delta_ms === "number"
                    ? data.thinking_delta_ms / 1000
                    : null
                }
                neutral
              />
            }
          />
        )}
        <StatTile
          label={t("week")}
          value={
            data.weekly_target
              ? `${fmt.number(data.sessions_this_week)} / ${fmt.number(data.weekly_target)}`
              : fmt.number(data.sessions_this_week)
          }
        />
      </dl>
    </section>
  );
}
