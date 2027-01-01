"use client";

import { ArrowButton } from "@/components/ui/arrow-button";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowUpRight, Target } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Progress } from "@/components/ui/progress";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getInterviewReport, reportKeys } from "@/features/report/api/report";
import { formatScore } from "@/features/report/utils/scoring";
import { useFormatters } from "@/lib/i18n/use-formatters";
import type { PracticeQuery } from "../api/dashboard";
import { recentPractice } from "../utils/practice-summary";
import { subjectTone } from "@/lib/tone";
import { DashboardCard, CardError, CardLoading } from "./dashboard-card";

export function PracticeFocusCard({
  query,
  className,
}: {
  query: PracticeQuery;
  className?: string;
}) {
  const t = useTranslations("candidate.dashboard.focus");
  const user = useSessionUser();
  const fmt = useFormatters();
  const latest = recentPractice(query.data?.items ?? []).find(
    (item) =>
      // An abandoned session is "completed" too but has no score and nothing to work on.
      item.status === "completed" && item.score !== null,
  );
  const report = useQuery({
    queryKey: reportKeys.detail(user.id, latest?.id ?? "none"),
    queryFn: latest
      ? ({ signal }) => getInterviewReport(latest.id, signal)
      : skipToken,
    retry: false,
  });
  const assessedMetrics =
    report.data?.type === "practice"
      ? [...(report.data.breakdown ?? [])]
          .filter(
            (metric) =>
              metric.weight === null ||
              metric.weight === undefined ||
              metric.weight > 0,
          )
          .filter((metric) => metric.score !== null)
      : [];
  const metrics = assessedMetrics
    .filter((metric) => (metric.score ?? 0) < 100)
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))
    .slice(0, 3);
  const allPerfect = assessedMetrics.length > 0 && metrics.length === 0;
  const pending = query.isPending || (Boolean(latest) && report.isPending);
  return (
    <DashboardCard
      icon={Target}
      iconTone={subjectTone.attention}
      isLoading={pending}
      title={t("title")}
      className={className}
    >
      {pending ? (
        <CardLoading label={t("loading")} />
      ) : query.isError || report.isError ? (
        <CardError
          message={t("error")}
          disabled={query.isFetching || report.isFetching}
          onRetry={() =>
            void (query.isError ? query.refetch() : report.refetch())
          }
        />
      ) : !metrics.length ? (
        <EmptyState
          variant="plain"
          icons={[Target]}
          title={t(
            allPerfect
              ? "allStrongTitle"
              : latest
                ? "unassessedTitle"
                : "emptyTitle",
          )}
          description={
            allPerfect ? t("allStrong") : latest ? t("unassessed") : null
          }
          action={
            latest
              ? {
                  label: t("view"),
                  href: routes.reports.detail(latest.id),
                  variant: "outline",
                }
              : {
                  label: t("startPractice"),
                  href: routes.interviews.root,
                  variant: "outline",
                }
          }
          className="min-h-40 px-0! py-2!"
        />
      ) : (
        <>
          <ul className="space-y-5">
            {metrics.map((metric) => (
              <li key={metric.metric_id} className="space-y-2">
                <div className="flex items-start justify-between gap-4 text-sm">
                  <span className="min-w-0 font-medium break-words">
                    {metric.name}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {formatScore(metric.score ?? 0, fmt.number)}
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      / 100
                    </span>
                  </span>
                </div>
                <Progress value={metric.score} aria-label={metric.name} />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <p className="max-w-56 text-xs leading-relaxed text-muted-foreground">
              {latest?.role_profile_title} ·{" "}
              {latest && fmt.date(latest.started_at, "calendarDay")}
            </p>
            <ArrowButton
              variant="ghost"
              arrow={ArrowUpRight}
              className="px-0"
              href={routes.reports.detail(latest!.id)}
              label={t("view")}
            />
          </div>
        </>
      )}
    </DashboardCard>
  );
}
