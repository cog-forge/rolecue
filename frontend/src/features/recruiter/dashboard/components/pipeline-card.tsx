"use client";

import { Filter } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { motion, useReducedMotion } from "motion/react";
import { routes } from "@/config/routes";
import {
  applicationSearch,
  defaultApplicationFilters,
} from "@/features/recruiter/applications/utils/application-filters";
import type { ApplicationStatus } from "@/features/recruiter/applications/schemas/application-schema";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import type { RecruiterOverview } from "../schemas/overview-schema";
import { subjectTone } from "@/lib/tone";
import { OverviewCard } from "./overview-card";

const stages = [
  "pending",
  "interview_eligible",
  "interviewed",
  "approved",
  "rejected",
] as const satisfies readonly ApplicationStatus[];

const tone: Record<(typeof stages)[number], string> = {
  pending: "bg-rolecue-brand/55",
  interview_eligible: "bg-rolecue-brand/70",
  interviewed: "bg-rolecue-brand/85",
  approved: "bg-emerald-600/80 dark:bg-emerald-500/80",
  rejected: "bg-muted-foreground/45",
};

// Where every application of the recruiter's postings stands now, as bars that grow in. Each row opens the
// inbox on that status.
export function PipelineCard({
  overview,
  className,
}: {
  overview: RecruiterOverview;
  className?: string;
}) {
  const t = useTranslations("recruiter.dashboard.pipeline");
  const fmt = useFormatters();
  const reduce = useReducedMotion();
  const counts = overview.applications;
  const total = stages.reduce((sum, stage) => sum + counts[stage], 0);
  return (
    <OverviewCard
      id="recruiter-pipeline"
      title={t("title")}
      icon={Filter}
      iconTone={subjectTone.application}
      description={t("description")}
      className={className}
    >
      {total === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="space-y-1">
          {stages.map((stage, index) => {
            const count = counts[stage];
            return (
              <li key={stage}>
                <Link
                  href={`${routes.recruiter.applications}${applicationSearch({ ...defaultApplicationFilters, status: stage })}`}
                  className="group block rounded-lg px-2 py-2 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-muted-foreground group-hover:text-foreground">
                      {t(stage)}
                    </span>
                    <span className="font-medium tabular-nums">
                      {fmt.number(count)}
                    </span>
                  </div>
                  <div
                    aria-hidden
                    className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
                  >
                    <motion.div
                      className={cn("h-full rounded-full", tone[stage])}
                      initial={reduce ? false : { width: 0 }}
                      animate={{ width: `${(count / total) * 100}%` }}
                      transition={{
                        duration: reduce ? 0 : 0.7,
                        delay: reduce ? 0 : index * 0.07,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                    />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </OverviewCard>
  );
}
