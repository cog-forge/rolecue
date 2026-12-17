"use client";
import { EmptyState } from "@/components/ui/empty-state";

import { ErrorState } from "@/components/ui/error-state";

import { useTranslations } from "next-intl";

import { useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  CircleAlert,
  Clock,
  GraduationCap,
  History,
  Inbox,
  LoaderCircle,
  Play,
} from "lucide-react";
import { ArrowButton } from "@/components/ui/arrow-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { TableSkeleton } from "@/components/ui/skeleton-presets";
import type { DataTableColumn } from "@/components/data-table/data-table";
import {
  DataPanel,
  PanelPagination,
  PanelTable,
} from "@/components/data-table/data-panel";
import { FilterChips } from "@/components/data-table/panel-controls";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { formatInterviewTime } from "@/features/report/utils/report-text";
import { formatScore } from "@/features/report/utils/scoring";
import { historyKeys, listInterviewHistory } from "../api/history";
import { HISTORY_PAGE_SIZE, type HistoryItem } from "../schemas/history-schema";
import { isAccessDenied } from "../utils/api-status";
import {
  historyHref,
  historyTypeFilters,
  parseHistoryFilters,
  type HistoryFilters,
  type HistoryTypeFilter,
} from "../utils/history-params";
import { useFormatters } from "@/lib/i18n/use-formatters";

// The Candidate's own interviews, newest first. Type and page come from the URL, so reload and
// back keep the view.
export function InterviewHistory() {
  const t = useTranslations("candidate.history");
  const user = useSessionUser();
  const cache = useQueryClient();
  const params = useSearchParams();
  const filters = parseHistoryFilters(params);

  const query = useQuery({
    queryKey: historyKeys.list(user.id, filters),
    queryFn: ({ signal }) => listInterviewHistory(filters, signal),
    refetchOnMount: "always",
    retry: false,
    placeholderData: keepPreviousData,
  });
  const denied = isAccessDenied(query.error);
  useEffect(() => {
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);

  return (
    <section className="mx-auto w-full max-w-6xl space-y-6">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold tracking-[0.12em] text-brand-primary-ink uppercase">
          {t("eyebrow")}
        </p>
        <PageHeader
          title={t("heading")}
          description={t("description")}
          actions={
            <Button
              asChild
              className="h-10 cursor-pointer gap-2 rounded-md font-medium"
            >
              <Link href={routes.interviews.root}>
                <Play className="size-4" aria-hidden="true" />
                {t("startPractice")}
              </Link>
            </Button>
          }
        />
      </div>

      {denied ? (
        <ErrorState
          title={t("denied")}
          description={t("checking")}
        ></ErrorState>
      ) : query.isError ? (
        <ErrorState
          title={t("error")}
          description={t("tryLater")}
          onRetry={() => void query.refetch()}
          retryLabel={t("retry")}
          isRetrying={query.isFetching}
        ></ErrorState>
      ) : (
        <HistoryPanel
          filters={filters}
          loading={query.isPending || query.isPlaceholderData}
          items={query.data?.items ?? []}
          total={query.data?.total ?? 0}
        />
      )}
    </section>
  );
}

function HistoryPanel({
  filters,
  loading,
  items,
  total,
}: {
  filters: HistoryFilters;
  loading: boolean;
  items: HistoryItem[];
  total: number;
}) {
  const t = useTranslations("candidate.history");
  const page = filters.page;
  const current: HistoryTypeFilter = filters.type ?? "all";
  // The URL changes at once, without waiting for the server to render the route again, so the tab and the
  // skeleton react to the click itself.
  const go = (next: HistoryFilters) =>
    window.history.pushState(null, "", historyHref(next));
  const pastEnd = !loading && items.length === 0 && page > 1;
  const empty = !loading && items.length === 0 && page === 1;
  return (
    <DataPanel
      icon={History}
      summary={loading ? t("loading") : t("summary", { total })}
      toolbar={
        <FilterChips<HistoryTypeFilter>
          label={t("filter")}
          value={current}
          disabled={loading}
          onChange={(type) =>
            go({ type: type === "all" ? undefined : type, page: 1 })
          }
          options={historyTypeFilters.map((type) => ({
            id: type,
            label: t(`types.${type}`),
          }))}
        />
      }
      footer={
        total > 0 && (
          <PanelPagination
            page={page}
            pageSize={HISTORY_PAGE_SIZE}
            total={total}
            disabled={loading}
            label={t("pagination")}
            onPageChange={(next) => go({ type: filters.type, page: next })}
          />
        )
      }
    >
      {loading ? (
        <TableSkeleton columns={5} label={t("loading")} />
      ) : pastEnd ? (
        <EmptyState variant="plain" title={t("pastEnd")} description="">
          <ArrowButton
            variant="outline"
            className="mt-4"
            href={historyHref({ type: filters.type, page: 1 })}
            label={t("firstPage")}
          />
        </EmptyState>
      ) : empty ? (
        <EmptyState
          variant="plain"
          icons={[Inbox]}
          title={
            filters.type === "practice"
              ? t("emptyPractice")
              : filters.type === "recruitment"
                ? t("emptyRecruitment")
                : t("empty")
          }
          description={t("emptyDescription")}
          onResetFilters={
            filters.type ? () => go({ type: undefined, page: 1 }) : undefined
          }
          action={
            filters.type !== "recruitment"
              ? {
                  label: t("startPractice"),
                  href: routes.interviews.root,
                  icon: Play,
                }
              : undefined
          }
          secondaryAction={{
            label: t("dashboard"),
            href: routes.dashboard,
          }}
        />
      ) : (
        <HistoryTable items={items} />
      )}
    </DataPanel>
  );
}

function HistoryTable({ items }: { items: HistoryItem[] }) {
  const t = useTranslations("candidate.history");
  const fmt = useFormatters();
  const titleOf = (item: HistoryItem) =>
    item.job_posting_title ?? item.role_profile_title;
  const columns: DataTableColumn<HistoryItem>[] = [
    {
      id: "interview",
      header: t("columns.interview"),
      cell: (item) => (
        <div className="flex min-w-0 max-w-80 flex-col items-start gap-1.5">
          <Link
            href={routes.reports.detail(item.id)}
            className="cursor-pointer rounded-sm font-medium underline-offset-4 outline-none [overflow-wrap:anywhere] hover:text-brand-primary-ink hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {titleOf(item)}
          </Link>
          <Badge variant="outline" className="gap-1.5">
            {item.type === "recruitment" ? (
              <Briefcase className="size-3 shrink-0" aria-hidden="true" />
            ) : (
              <GraduationCap className="size-3 shrink-0" aria-hidden="true" />
            )}
            {t(`reportType.${item.type}`)}
          </Badge>
        </div>
      ),
    },
    {
      id: "started",
      header: t("columns.started"),
      className: "text-xs text-muted-foreground tabular-nums",
      cell: (item) => (
        <time dateTime={item.started_at}>
          {formatInterviewTime(item.started_at, fmt)}
        </time>
      ),
    },
    {
      id: "status",
      header: t("columns.status"),
      cell: (item) => (
        <div className="flex flex-col items-start gap-1">
          <HistoryStatusBadge status={item.status} />
          {/* An interview that did not end normally says how it ended. */}
          {item.end_reason && item.end_reason !== "completed" && (
            <span
              data-testid="history-end-reason"
              className="text-xs text-muted-foreground"
            >
              {t(`endReason.${item.end_reason}`)}
            </span>
          )}
        </div>
      ),
    },
    {
      id: "score",
      header: t("columns.score"),
      cell: (item) =>
        item.type === "practice" ? (
          item.score !== null ? (
            <ScoreMeter
              value={item.score}
              label={t("scoreValue", {
                score: formatScore(item.score, fmt.number),
              })}
            />
          ) : (
            <span className="text-xs text-muted-foreground">
              {item.score_outcome === "withheld"
                ? t("scoreWithheld")
                : t("noScore")}
            </span>
          )
        ) : null,
    },
    {
      id: "next",
      header: t("columns.next"),
      cell: (item) => (
        <div className="flex flex-wrap items-center gap-x-4">
          {item.status === "in_progress" && (
            <Link
              href={routes.interviews.room(item.id)}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-sm text-sm font-medium text-brand-primary-ink underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {t("continue")}
            </Link>
          )}
          {item.application_id ? (
            <Link
              href={routes.application(item.application_id)}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-sm text-sm font-medium text-brand-primary-ink underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {t("application")}
            </Link>
          ) : null}
        </div>
      ),
    },
  ];
  return (
    <PanelTable
      rows={items}
      columns={columns}
      getRowId={(item) => item.id}
      label={t("list")}
      rowActionLabel={t("columns.open")}
      rowAction={(item) => (
        <Link
          href={routes.reports.detail(item.id)}
          aria-label={t("openReport", { title: titleOf(item) ?? "" })}
          title={t("openReport", { title: titleOf(item) ?? "" })}
          className="inline-grid size-10 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ArrowUpRight className="size-4" aria-hidden />
        </Link>
      )}
    />
  );
}

function HistoryStatusBadge({ status }: { status: HistoryItem["status"] }) {
  const t = useTranslations("candidate.history");
  if (status === "completed") {
    return (
      <Badge variant="positive" className="h-6 gap-1.5 px-2.5">
        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
        {t("status.completed")}
      </Badge>
    );
  }
  if (status === "failed") {
    return (
      <Badge
        variant="destructive"
        className="h-6 gap-1.5 border-destructive/30 px-2.5"
      >
        <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
        {t("status.failed")}
      </Badge>
    );
  }
  if (status === "pending") {
    return (
      <Badge
        variant="outline"
        className="h-6 gap-1.5 border-primary/25 bg-primary/10 px-2.5 text-brand-primary-ink"
      >
        <LoaderCircle
          className="size-3.5 shrink-0 motion-safe:animate-spin"
          aria-hidden="true"
        />
        {t("status.pending")}
      </Badge>
    );
  }
  return (
    <Badge
      variant="secondary"
      className="h-6 gap-1.5 border-border/80 px-2.5 text-secondary-foreground"
    >
      <Clock className="size-3.5 shrink-0" aria-hidden="true" />
      {t("status.in_progress")}
    </Badge>
  );
}

// The score as a number and a bar that fills in. The number carries the meaning; the bar is for the eye.
function ScoreMeter({ value, label }: { value: number; label: string }) {
  const reduce = useReducedMotion();
  return (
    <div className="w-32 space-y-1.5">
      <p className="text-sm font-medium tabular-nums">{label}</p>
      <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
        <motion.div
          className="h-full rounded-full bg-primary"
          initial={reduce ? false : { width: 0 }}
          animate={{ width: `${Math.max(0, Math.min(100, value))}%` }}
          transition={{ duration: reduce ? 0 : 0.7, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
    </div>
  );
}
