"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowRight, History } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import {
  historyKeys,
  listInterviewHistory,
} from "@/features/history/api/history";
import { historyHref } from "@/features/history/utils/history-params";
import { formatScore } from "@/features/report/utils/scoring";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { SectionHeading } from "@/components/ui/section-heading";

const practiceHistory = { type: "practice", page: 1 } as const;
const RECENT_COUNT = 3;

export function RecentPractice({ userId }: { userId: string }) {
  const t = useTranslations("candidate.interviewHub.recent");
  const history = useTranslations("candidate.history");
  const fmt = useFormatters();
  const query = useQuery({
    queryKey: historyKeys.list(userId, practiceHistory),
    queryFn: ({ signal }) => listInterviewHistory(practiceHistory, signal),
    refetchOnMount: "always",
    retry: false,
  });
  const items = (query.data?.items ?? [])
    .filter((item) => item.status !== "in_progress")
    .slice(0, RECENT_COUNT);

  return (
    <section
      aria-labelledby="recent-practice"
      className="min-w-0 space-y-4 rounded-3xl bg-card p-5 shadow-card ring-1 ring-border/70 sm:p-6"
    >
      <SectionHeading
        id="recent-practice"
        icon={History}
        title={t("title")}
        className="min-h-11"
        actions={
          <Link
            href={historyHref(practiceHistory)}
            className="group inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-medium text-rolecue-brand underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {t("viewAll")}
            <ArrowRight
              aria-hidden
              className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
            />
          </Link>
        }
      />
      {query.isPending ? (
        <Skeleton
          role="status"
          aria-label={history("loading")}
          className="h-36 rounded-lg"
        />
      ) : query.isError ? (
        <ErrorState
          description={history("error")}
          onRetry={() => void query.refetch()}
          retryLabel={history("retry")}
          isRetrying={query.isFetching}
        />
      ) : items.length === 0 ? (
        <EmptyState
          variant="dashed"
          icons={[History]}
          title={t("emptyTitle")}
          description={t("empty")}
          action={{
            label: t("startAction"),
            href: routes.interviews.new.setup,
            icon: ArrowRight,
            variant: "outline",
          }}
          className="min-h-44 p-6 sm:p-7"
        />
      ) : (
        <ol className="divide-y">
          {items.map((item) => {
            const title = item.role_profile_title || t("untitled");
            return (
              <li key={item.id}>
                <Link
                  href={routes.reports.detail(item.id)}
                  className="group flex min-h-11 items-center justify-between gap-4 rounded-sm py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium leading-snug [overflow-wrap:anywhere] group-hover:underline group-hover:underline-offset-4">
                      {title}
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      <time dateTime={item.started_at}>
                        {fmt.date(item.started_at, "dayMonthYear")}
                      </time>
                      {" · "}
                      {item.status === "completed" &&
                      item.end_reason &&
                      item.end_reason !== "completed"
                        ? history(`endReason.${item.end_reason}`)
                        : history(`status.${item.status}`)}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-sm sm:gap-3">
                    {item.score !== null ? (
                      <span className="font-heading text-lg leading-tight font-bold tabular-nums">
                        {history("scoreValue", {
                          score: formatScore(item.score, fmt.number),
                        })}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">
                        <span className="sr-only">
                          {item.score_outcome === "withheld"
                            ? history("scoreWithheld")
                            : history("noScore")}
                        </span>
                        <span aria-hidden>—</span>
                      </span>
                    )}
                    <ArrowRight
                      aria-hidden
                      className="size-4 text-muted-foreground group-hover:text-rolecue-brand motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
                    />
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
