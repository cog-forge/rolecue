"use client";

import { useTranslations } from "next-intl";
import { motion, useReducedMotion } from "motion/react";
import {
  AlarmClockOff,
  CheckCircle2,
  CircleAlert,
  Clock,
  LoaderCircle,
  LogOut,
  MoonStar,
  OctagonMinus,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatScore } from "@/features/report/utils/scoring";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import type { HistoryItem } from "../schemas/history-schema";

const states = {
  in_progress: { icon: Clock, tone: "bg-tone-sky-soft text-tone-sky" },
  pending: {
    icon: LoaderCircle,
    tone: "bg-brand-secondary text-brand-secondary-foreground",
  },
  failed: { icon: CircleAlert, tone: "bg-tone-rose-soft text-tone-rose" },
  completed: { icon: CheckCircle2, tone: "bg-tone-mint-soft text-tone-mint" },
} as const;

const endings = {
  timed_out: { icon: AlarmClockOff, tone: "bg-tone-sun-soft text-tone-sun" },
  abandoned: { icon: MoonStar, tone: "bg-tone-sun-soft text-tone-sun" },
  left: { icon: LogOut, tone: "bg-tone-rose-soft text-tone-rose" },
  stopped_early: {
    icon: OctagonMinus,
    tone: "bg-tone-lilac-soft text-tone-lilac",
  },
} as const;

/**
 * The one result of an interview. A row never shows two: how a practice ended is told by its report, and here only
 * the score or, without one, why there is none. A company interview has no score to show, so it says how it ended.
 */
export function HistoryResult({ item }: { item: HistoryItem }) {
  const t = useTranslations("candidate.history");
  const fmt = useFormatters();
  const recruitment = item.type === "recruitment";
  // That its evaluation failed is not the Candidate's to see: a company interview reads as finished.
  const status =
    recruitment && item.status === "failed" ? "completed" : item.status;

  if (status !== "completed") {
    const state = states[status];
    return (
      <Badge data-testid="history-result" className={cn("gap-1.5", state.tone)}>
        <state.icon
          aria-hidden
          className={cn(status === "pending" && "motion-safe:animate-spin")}
        />
        {t(`status.${status}`)}
      </Badge>
    );
  }
  if (recruitment) {
    const reason =
      item.end_reason && item.end_reason !== "completed"
        ? item.end_reason
        : null;
    const ending = reason ? endings[reason] : states.completed;
    return (
      <Badge
        data-testid="history-result"
        className={cn("gap-1.5", ending.tone)}
      >
        <ending.icon aria-hidden />
        {t(reason ? `endReason.${reason}` : "status.completed")}
      </Badge>
    );
  }
  if (item.score !== null)
    return (
      <ScoreMeter
        value={item.score}
        label={t("scoreValue", { score: formatScore(item.score, fmt.number) })}
      />
    );
  return (
    <span data-testid="history-result" className="text-muted-foreground">
      {t(item.score_outcome === "withheld" ? "scoreWithheld" : "noScore")}
    </span>
  );
}

// The score as a number and a bar that fills in. The number carries the meaning; the bar is for the eye.
function ScoreMeter({ value, label }: { value: number; label: string }) {
  const reduce = useReducedMotion();
  return (
    <div
      data-testid="history-result"
      className="flex items-center gap-3 whitespace-nowrap"
    >
      <span className="min-w-24 font-medium tabular-nums">{label}</span>
      <span
        aria-hidden
        className="h-1.5 w-16 overflow-hidden rounded-full bg-muted lg:w-24"
      >
        <motion.span
          className="block h-full rounded-full bg-primary"
          initial={reduce ? false : { width: 0 }}
          animate={{ width: `${Math.max(0, Math.min(100, value))}%` }}
          transition={{ duration: reduce ? 0 : 0.7, ease: [0.22, 1, 0.36, 1] }}
        />
      </span>
    </div>
  );
}
