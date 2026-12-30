"use client";

import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { ANY_TIME } from "@/lib/date-range";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { EmptyState } from "@/components/ui/empty-state";
import { ChartNoAxesCombined } from "lucide-react";
import { routes } from "@/config/routes";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { formatScore } from "@/features/report/utils/scoring";
import {
  dashboardKeys,
  listPracticeInterviews,
  PRACTICE_RANGE_SIZE,
} from "../api/dashboard";
import { recentPractice, hasCompleteScore } from "../utils/practice-summary";
import { subjectTone } from "@/lib/tone";
import { CardError, CardLoading, DashboardCard } from "./dashboard-card";
import { PracticeScoreChart } from "./practice-score-chart";

export function PracticeProgressCard({ className }: { className?: string }) {
  const t = useTranslations("candidate.dashboard.progress");
  const fmt = useFormatters();
  const user = useSessionUser();
  const [range, setRange] = useState(ANY_TIME);
  const query = useQuery({
    queryKey: dashboardKeys.practiceIn(user.id, range),
    queryFn: ({ signal }) =>
      listPracticeInterviews(PRACTICE_RANGE_SIZE, signal, range),
    retry: false,
    placeholderData: keepPreviousData,
  });
  const items = query.data?.items;
  // The same points for the same data: a new array would cut the drawing of the line short when the page draws again.
  const { scored, data } = useMemo(() => {
    const recent = recentPractice(items ?? []);
    return {
      scored: recent.filter(hasCompleteScore),
      data: [...recent].reverse().map((item, index) => ({
        session: String(index + 1),
        date: fmt.date(item.started_at, "calendarDay"),
        title: item.role_profile_title,
        score: hasCompleteScore(item) ? item.score : null,
      })),
    };
  }, [items, fmt]);
  const latest = scored[0];
  const best = scored.length
    ? Math.max(...scored.map((item) => item.score))
    : null;
  return (
    <DashboardCard
      icon={ChartNoAxesCombined}
      iconTone={subjectTone.score}
      isLoading={query.isPending}
      title={t("title")}
      className={className}
      action={
        <DateRangePicker
          label={t("windowLabel")}
          value={range}
          onChange={setRange}
        />
      }
    >
      {query.isPending ? (
        <CardLoading label={t("loading")} />
      ) : query.isError ? (
        <CardError
          message={t("error")}
          disabled={query.isFetching}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm text-muted-foreground">{t("latest")}</p>
              <p className="mt-1 font-heading text-5xl leading-none font-extrabold tabular-nums sm:text-6xl">
                {latest ? (
                  formatScore(latest.score, fmt.number)
                ) : (
                  <span className="font-sans text-3xl font-normal text-muted-foreground sm:text-4xl">
                    —
                  </span>
                )}
                <span className="ml-2 font-sans text-lg font-medium text-muted-foreground">
                  / 100
                </span>
              </p>
              {latest && (
                <p className="mt-2 text-sm text-muted-foreground">
                  {latest.role_profile_title}
                </p>
              )}
            </div>
            <dl className="flex gap-6 text-sm">
              <div>
                <dt className="text-muted-foreground">{t("sessions")}</dt>
                <dd className="mt-1 font-heading text-2xl leading-tight font-bold tabular-nums">
                  {fmt.number(query.data.total)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t("best")}</dt>
                <dd className="mt-1 font-heading text-2xl leading-tight font-bold tabular-nums">
                  {best !== null ? (
                    formatScore(best, fmt.number)
                  ) : (
                    <span className="font-sans font-normal text-muted-foreground">
                      —
                    </span>
                  )}
                </dd>
              </div>
            </dl>
          </div>
          {scored.length ? (
            <>
              <PracticeScoreChart
                key={`${range.from}-${range.to}`}
                data={data}
              />
              <details className="mt-2 border-t text-xs text-muted-foreground">
                <summary className="flex min-h-9 cursor-pointer items-center rounded-md py-2 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
                  {t("viewValues")}
                </summary>
                <ul className="space-y-2 pb-2">
                  {scored.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap justify-between gap-2"
                    >
                      <span>
                        {fmt.date(item.started_at, "calendarDay")} ·{" "}
                        {item.role_profile_title}
                      </span>
                      <span className="font-medium tabular-nums text-foreground">
                        {formatScore(item.score, fmt.number)}/100
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </>
          ) : (
            <EmptyState
              variant="plain"
              icons={[ChartNoAxesCombined]}
              title={
                range.from || range.to ? t("emptyPeriod") : t("emptyTitle")
              }
              description={null}
              action={{
                label: t("startPractice"),
                href: routes.interviews.root,
                variant: "outline",
              }}
              className="min-h-52 px-0! py-6!"
            />
          )}
        </>
      )}
    </DashboardCard>
  );
}
