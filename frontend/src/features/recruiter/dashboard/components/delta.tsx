"use client";

import { useTranslations } from "next-intl";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import type { Change } from "../utils/compare";

// A figure's movement against the previous period, as an arrow, a number and words, never colour alone.
export function Delta({
  change,
  unit = "percent",
  className,
}: {
  change: Change;
  unit?: "percent" | "points";
  className?: string;
}) {
  const t = useTranslations("recruiter.dashboard.compare");
  const fmt = useFormatters();
  if (change.kind === "none") return null;
  const tone =
    change.kind === "up" || change.kind === "new"
      ? "text-emerald-700 dark:text-emerald-400"
      : change.kind === "down"
        ? "text-rose-700 dark:text-rose-400"
        : "text-muted-foreground";
  const Icon =
    change.kind === "up" || change.kind === "new"
      ? ArrowUpRight
      : change.kind === "down"
        ? ArrowDownRight
        : Minus;
  let text: string;
  if (change.kind === "up" || change.kind === "down") {
    text =
      unit === "points"
        ? t(change.kind === "up" ? "pointsUp" : "pointsDown", {
            points: fmt.number(change.amount, { maximumFractionDigits: 1 }),
          })
        : t(change.kind, { percent: fmt.percent(change.amount) });
  } else {
    text = t(change.kind);
  }
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium",
        tone,
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {text}
    </span>
  );
}
