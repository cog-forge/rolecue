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
      className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-tone-sun/25 bg-tone-sun-soft px-3 py-2 text-sm"
    >
      <TriangleAlert className="size-4 shrink-0 text-tone-sun" aria-hidden />
      <h2 className="font-medium">{t("title")}</h2>
      <InfoTip label={t("title")}>{t("body")}</InfoTip>
      {gaps.map((gap) => (
        <span
          key={gap.metric_id}
          className="rounded-full border border-tone-sun/25 bg-card/70 px-2 py-0.5 text-xs"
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
