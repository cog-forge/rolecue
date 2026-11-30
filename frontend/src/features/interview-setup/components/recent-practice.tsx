"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowUpRight, ClipboardList } from "lucide-react";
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
      className="min-w-0 rounded-xl border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2
          id="recent-practice"
          className="text-lg font-semibold tracking-tight"
        >
          {t("title")}
        </h2>
        <Link
          href={historyHref(practiceHistory)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium text-rolecue-brand outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {t("viewAll")}
          <ArrowUpRight aria-hidden className="size-4" />
        </Link>
      </div>
      {query.isPending ? (
        <Skeleton
          role="status"
          aria-label={history("loading")}
          className="mt-2 h-36 rounded-lg"
        />
      ) : query.isError ? (
        <ErrorState
          description={history("error")}
          onRetry={() => void query.refetch()}
          retryLabel={history("retry")}
          isRetrying={query.isFetching}
        />
      ) : items.length === 0 ? (
        <div className="mt-2 flex items-center gap-3 rounded-lg bg-muted p-4">
          <ClipboardList
            aria-hidden
            className="size-5 shrink-0 text-muted-foreground"
          />
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        </div>
      ) : (
        <ul className="mt-1 divide-y">
          {items.map((item) => {
            const title = item.role_profile_title || t("untitled");
            return (
              <li key={item.id}>
                <Link
                  href={routes.reports.detail(item.id)}
                  className="group flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className="min-w-0 flex-1 basis-40">
                    <span className="block text-sm font-medium [overflow-wrap:anywhere] group-hover:underline group-hover:underline-offset-4">
                      {title}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      <time dateTime={item.started_at}>
                        {fmt.date(item.started_at, "dayMonthYear")}
                      </time>
                      {" · "}
                      {history(`status.${item.status}`)}
                    </span>
                  </span>
                  {item.score !== null && (
                    <span className="shrink-0 rounded-md bg-rolecue-brand/10 px-2 py-1 text-xs font-semibold text-rolecue-brand tabular-nums">
                      {history("scoreValue", {
                        score: formatScore(item.score, fmt.number),
                      })}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
