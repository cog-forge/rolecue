"use client";

import { useFormatter, useTranslations } from "next-intl";
import { TriangleAlert } from "lucide-react";
import { InfoTip } from "@/components/ui/info-tip";
import type { DifficultyGap } from "../schemas/question-bank-schema";

// KAN-412: names each metric the bank covers without every difficulty step. The adaptive interview can
// only move to a step the bank has, so this is advice, never a reason the posting cannot be submitted.
// One quiet line: the explanation sits in the (i), the gaps are small chips.
export function DifficultyGaps({ gaps }: { gaps: DifficultyGap[] }) {
  const t = useTranslations("recruiter.questionBank.difficultyGaps");
  const tDifficulty = useTranslations("recruiter.questionBank.difficulty");
  const format = useFormatter();
  if (gaps.length === 0) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-amber-500/30 bg-amber-50 px-3 py-2 text-sm dark:border-amber-400/30 dark:bg-amber-500/10"
    >
      <TriangleAlert
        className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
        aria-hidden
      />
      <span className="font-medium">{t("title")}</span>
      <InfoTip label={t("title")}>{t("body")}</InfoTip>
      {gaps.map((gap) => (
        <span
          key={gap.metric_id}
          className="rounded-full border border-amber-500/30 bg-background/70 px-2 py-0.5 text-xs"
        >
          {t("item", {
            metric: gap.metric_name,
            levels: format.list(
              gap.missing.map((step) => tDifficulty(step)),
              { type: "disjunction" },
            ),
          })}
        </span>
      ))}
    </div>
  );
}
