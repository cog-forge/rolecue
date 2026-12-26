"use client";

import { Trophy } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { motion, useReducedMotion } from "motion/react";
import { routes } from "@/config/routes";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { percentChange } from "../utils/compare";
import type { RecruiterOverview } from "../schemas/overview-schema";
import { Delta } from "./delta";
import { subjectTone } from "@/lib/tone";
import { OverviewCard } from "./overview-card";

// The postings that drew the most applications this period, each against the period before.
export function TopPostingsCard({
  overview,
  className,
}: {
  overview: RecruiterOverview;
  className?: string;
}) {
  const t = useTranslations("recruiter.dashboard.top");
  const fmt = useFormatters();
  const reduce = useReducedMotion();
  const postings = overview.top_postings;
  const max = Math.max(1, ...postings.map((posting) => posting.applications));
  return (
    <OverviewCard
      id="recruiter-top-postings"
      title={t("title")}
      icon={Trophy}
      iconTone={subjectTone.score}
      description={t("description", { days: overview.window.days })}
      className={className}
    >
      {postings.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ol className="space-y-1">
          {postings.map((posting, index) => (
            <li key={posting.id}>
              <Link
                href={routes.recruiter.jobPosting(posting.id)}
                className="block rounded-lg px-2 py-2 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-sm font-medium">
                    {posting.title}
                  </span>
                  <span className="shrink-0 text-sm tabular-nums">
                    {t("applications", { count: posting.applications })}
                  </span>
                </div>
                <div
                  aria-hidden
                  className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
                >
                  <motion.div
                    className="h-full rounded-full bg-rolecue-brand/70"
                    initial={reduce ? false : { width: 0 }}
                    animate={{
                      width: `${(posting.applications / max) * 100}%`,
                    }}
                    transition={{
                      duration: reduce ? 0 : 0.7,
                      delay: reduce ? 0 : index * 0.07,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                  />
                </div>
                <Delta
                  className="mt-1.5"
                  change={percentChange(
                    posting.applications,
                    posting.previous_applications,
                  )}
                />
                <span className="sr-only">
                  {t("before", {
                    count: fmt.number(posting.previous_applications),
                  })}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </OverviewCard>
  );
}
