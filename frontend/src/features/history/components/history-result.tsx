"use client";

import { useTranslations } from "next-intl";
import { motion, useReducedMotion } from "motion/react";
import { Clock, LoaderCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatScore } from "@/features/report/utils/scoring";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import type { HistoryItem } from "../schemas/history-schema";

// Only what is still going on gets a badge, so a list of finished interviews stays quiet.
const running = {
  in_progress: { icon: Clock, tone: "bg-tone-sky-soft text-tone-sky" },
  pending: {
    icon: LoaderCircle,
    tone: "bg-brand-secondary text-brand-secondary-foreground",
  },
} as const;

/**
 * The one result of an interview, in as few kinds as possible: running, being evaluated, a score or none. Why there is
 * no score and how the interview ended (left early, time ran out, evaluation failed) is told by its details.
 */
export function HistoryResult({ item }: { item: HistoryItem }) {
  const t = useTranslations("candidate.history");
  const fmt = useFormatters();
  const recruitment = item.type === "recruitment";

  // The evaluation of a company interview is the Recruiter's: for the Candidate it is finished once it ended.
  if (
    item.status === "in_progress" ||
    (item.status === "pending" && !recruitment)
  ) {
    const state = running[item.status];
    return (
      <Badge data-testid="history-result" className={cn("gap-1.5", state.tone)}>
        <state.icon
          aria-hidden
          className={cn(
            item.status === "pending" && "motion-safe:animate-spin",
          )}
        />
        {t(`status.${item.status}`)}
      </Badge>
    );
  }
  if (!recruitment && item.score !== null)
    return (
      <ScoreMeter
        value={item.score}
        label={t("scoreValue", { score: formatScore(item.score, fmt.number) })}
      />
    );
  return (
    <span data-testid="history-result" className="text-muted-foreground">
      {t(recruitment ? "finished" : "withoutScore")}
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
