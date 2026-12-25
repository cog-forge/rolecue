"use client";

import { ArrowButton } from "@/components/ui/arrow-button";
import { useTranslations } from "next-intl";
import Link from "next/link";
import {
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  CircleMinus,
  Clock,
  History,
  PlayCircle,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { routes } from "@/config/routes";
import type { PracticeQuery } from "../api/dashboard";
import type { InterviewHistoryItem } from "../schemas/dashboard-schema";
import { recentPractice } from "../utils/practice-summary";
import { subjectTone } from "@/lib/tone";
import { CardError, CardLoading, DashboardCard } from "./dashboard-card";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { formatScore } from "@/features/report/utils/scoring";

export function PracticeActivityCard({
  query,
  className,
}: {
  query: PracticeQuery;
  className?: string;
}) {
  const t = useTranslations("candidate.dashboard.practice");
  return (
    <DashboardCard
      icon={History}
      iconTone={subjectTone.practice}
      isLoading={query.isPending}
      title={t("title")}
      className={className}
      action={
        <ArrowButton
          variant="ghost"
          arrow={ArrowUpRight}
          href={routes.history}
          label={t("view")}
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
      ) : query.data.total === 0 ? (
        <EmptyState
          variant="plain"
          icons={[History]}
          title={t("emptyTitle")}
          description={t("empty")}
          action={{
            label: t("startFirst"),
            href: routes.interviews.root,
            variant: "outline",
          }}
          className="min-h-40 px-0! py-2!"
        />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {t("count", {
              count: query.data.total,
              countText: String(query.data.total),
            })}{" "}
            · {t("recent")}
          </p>
          <ul className="divide-y">
            {recentPractice(query.data.items)
              .slice(0, 3)
              .map((item) => (
                <PracticeRow key={item.id} item={item} />
              ))}
          </ul>
        </>
      )}
    </DashboardCard>
  );
}

function PracticeRow({ item }: { item: InterviewHistoryItem }) {
  const t = useTranslations("candidate.dashboard.practice");
  const fmt = useFormatters();
  const StatusIcon =
    item.score_outcome === "withheld"
      ? CircleMinus
      : item.status === "in_progress"
        ? PlayCircle
        : item.status === "pending"
          ? Clock
          : item.status === "failed"
            ? CircleAlert
            : CircleCheck;
  return (
    <li>
      <Link
        href={routes.reports.detail(item.id)}
        className="group -mx-2 flex min-h-20 cursor-pointer items-center justify-between gap-4 rounded-md px-2 py-3 outline-none transition-colors duration-150 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <div className="min-w-0 space-y-1">
          <p className="truncate text-sm font-medium group-hover:underline underline-offset-4">
            {item.role_profile_title}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {fmt.date(item.started_at, "calendarDay")} ·{" "}
            {t(`status.${item.status}`)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {item.score !== null ? (
            <span className="text-sm font-semibold tabular-nums">
              {t("scoreValue", { score: formatScore(item.score, fmt.number) })}
              {item.score_outcome === "partial" && (
                <span className="block text-right text-xs font-normal text-muted-foreground">
                  {t("partial")}
                </span>
              )}
            </span>
          ) : (
            <Badge
              variant="secondary"
              className="h-auto min-h-5 max-w-32 gap-1 text-center leading-tight whitespace-normal"
            >
              <StatusIcon aria-hidden className="size-3 shrink-0" />
              {item.score_outcome === "withheld"
                ? t("scoreWithheld")
                : t(`status.${item.status}`)}
            </Badge>
          )}
          <ArrowUpRight aria-hidden className="size-4 text-muted-foreground" />
        </div>
      </Link>
    </li>
  );
}
