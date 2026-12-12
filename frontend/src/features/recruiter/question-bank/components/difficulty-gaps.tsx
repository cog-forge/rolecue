"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Notice } from "@/features/recruiter/job-postings/components/notice";
import type { DifficultyGap } from "../schemas/question-bank-schema";

// KAN-412: names each metric the bank covers without every difficulty step. The adaptive interview can
// only move to a step the bank has, so this is advice, never a reason the posting cannot be submitted.
export function DifficultyGaps({ gaps }: { gaps: DifficultyGap[] }) {
  const t = useTranslations("recruiter.questionBank.difficultyGaps");
  const tDifficulty = useTranslations("recruiter.questionBank.difficulty");
  const format = useFormatter();
  if (gaps.length === 0) return null;
  return (
    <Notice role="status" tone="info" title={t("title")}>
      <p>{t("body")}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {gaps.map((gap) => (
          <li key={gap.metric_id}>
            {t("item", {
              metric: gap.metric_name,
              levels: format.list(
                gap.missing.map((step) => tDifficulty(step)),
                { type: "disjunction" },
              ),
            })}
          </li>
        ))}
      </ul>
    </Notice>
  );
}
