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
  AlarmClockOff,
  Briefcase,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock,
  GraduationCap,
  Inbox,
  LoaderCircle,
  LogOut,
  MoonStar,
  OctagonMinus,
  Play,
} from "lucide-react";
import { ArrowButton } from "@/components/ui/arrow-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { IconTile } from "@/components/ui/icon-tile";
import { ANY_TIME, dayKey, lastDays } from "@/lib/date-range";
import { subjectTone } from "@/lib/tone";
import { cn } from "@/lib/utils";
import {
  DataPanel,
  openRow,
  PanelPagination,
} from "@/components/data-table/data-panel";
import { FilterBar } from "@/components/data-table/filter-bar";
import { FilterChips } from "@/components/data-table/panel-controls";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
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
    <section className="w-full space-y-6">
      <PageHeader
        title={t("heading")}
        actions={
          <Button asChild className="h-10 cursor-pointer gap-2 font-medium">
            <Link href={routes.interviews.root}>
              <Play className="size-4" aria-hidden="true" />
              {t("startPractice")}
            </Link>
          </Button>
        }
      />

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
  const range = filters.range ?? ANY_TIME;
  const dated = Boolean(range.from || range.to);
  const current: HistoryTypeFilter = filters.type ?? "all";
  // The URL changes at once, without waiting for the server to render the route again, so the tab and the
  // skeleton react to the click itself.
  const go = (next: HistoryFilters) =>
    window.history.pushState(null, "", historyHref(next));
  const pastEnd = !loading && items.length === 0 && page > 1;
  const empty = !loading && items.length === 0 && page === 1;
  return (
    <DataPanel
      toolbar={
        <FilterBar
          label={t("filter")}
          count={loading ? null : t("summary", { total })}
          actions={
            <DateRangePicker
              label={t("period")}
              value={range}
              onChange={(next) =>
                go({ type: filters.type, range: next, page: 1 })
              }
            />
          }
          segments={
            <FilterChips<HistoryTypeFilter>
              label={t("filter")}
              value={current}
              disabled={loading}
              onChange={(type) =>
                go({ type: type === "all" ? undefined : type, range, page: 1 })
              }
              options={historyTypeFilters.map((type) => ({
                id: type,
                label: t(`types.${type}`),
              }))}
            />
          }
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
            onPageChange={(next) =>
              go({ type: filters.type, range, page: next })
            }
          />
        )
      }
    >
      {loading ? (
        <HistorySkeleton label={t("loading")} />
      ) : pastEnd ? (
        <EmptyState
          variant="plain"
          cue="think"
          title={t("pastEnd")}
          description=""
        >
          <ArrowButton
            variant="outline"
            className="mt-4"
            href={historyHref({ type: filters.type, range, page: 1 })}
            label={t("firstPage")}
          />
        </EmptyState>
      ) : empty ? (
        <EmptyState
          variant="plain"
          icons={[Inbox]}
          cue="hello"
          title={
            dated
              ? t("emptyPeriod")
              : filters.type === "practice"
                ? t("emptyPractice")
                : filters.type === "recruitment"
                  ? t("emptyRecruitment")
                  : t("empty")
          }
          description={t("emptyDescription")}
          onResetFilters={
            filters.type || dated
              ? () => go({ type: undefined, page: 1 })
              : undefined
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
        <HistoryPeriods items={items} />
      )}
    </DataPanel>
  );
}

const reasonChip = {
  timed_out: { icon: AlarmClockOff, tone: "bg-tone-sun-soft text-tone-sun" },
  abandoned: { icon: MoonStar, tone: "bg-tone-sun-soft text-tone-sun" },
  left: { icon: LogOut, tone: "bg-tone-rose-soft text-tone-rose" },
  stopped_early: {
    icon: OctagonMinus,
    tone: "bg-tone-lilac-soft text-tone-lilac",
  },
} as const;

const titleOf = (item: HistoryItem) =>
  item.job_posting_title ?? item.role_profile_title ?? "";

// Today, yesterday, then one part per month, so a role practised again and again reads as one list and not as many.
function byPeriod(items: HistoryItem[]) {
  const today = lastDays(1).to;
  const yesterday = lastDays(2).from;
  const periods: { id: string; items: HistoryItem[] }[] = [];
  for (const item of items) {
    const day = dayKey(new Date(item.started_at));
    const id =
      day === today
        ? "today"
        : day === yesterday
          ? "yesterday"
          : day.slice(0, 7);
    const last = periods.at(-1);
    if (last?.id === id) last.items.push(item);
    else periods.push({ id, items: [item] });
  }
  return periods;
}

function HistoryPeriods({ items }: { items: HistoryItem[] }) {
  const t = useTranslations("candidate.history");
  const fmt = useFormatters();
  return (
    <div role="group" aria-label={t("list")} className="space-y-6">
      {byPeriod(items).map((group) => (
        <section key={group.id} className="space-y-2">
          <h2 className="px-1 text-sm font-semibold text-muted-foreground">
            {group.id === "today" || group.id === "yesterday"
              ? t(group.id)
              : fmt.date(`${group.id}-01`, "monthYear")}
          </h2>
          <ul className="divide-y overflow-hidden rounded-2xl bg-card shadow-card ring-1 ring-border/70">
            {group.items.map((item, index) => {
              const previous = group.items[index - 1];
              return (
                <HistoryRow
                  key={item.id}
                  item={item}
                  dated={group.id.includes("-")}
                  // Several goes at one role in a row name the role once.
                  repeated={
                    previous !== undefined &&
                    previous.type === item.type &&
                    titleOf(previous) === titleOf(item)
                  }
                />
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function HistoryRow({
  item,
  dated,
  repeated,
}: {
  item: HistoryItem;
  /** The heading over the row names a month, so the row says the day too. */
  dated: boolean;
  repeated: boolean;
}) {
  const t = useTranslations("candidate.history");
  const fmt = useFormatters();
  const recruitment = item.type === "recruitment";
  const title = titleOf(item);
  const started = fmt.date(
    item.started_at,
    dated ? "localDateTime" : "localTime",
  );
  const reason =
    item.end_reason && item.end_reason !== "completed" ? item.end_reason : null;
  const chip = reason && reasonChip[reason];
  return (
    <li
      onClick={openRow}
      className="grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 p-4 transition-colors duration-(--duration-quick) hover:bg-muted/60 has-[a[data-row-link]:focus-visible]:bg-muted/60 motion-reduce:transition-none md:grid-cols-[auto_minmax(0,1fr)_9rem_10rem_1.25rem] md:px-5"
    >
      {repeated ? (
        <span aria-hidden className="w-10" />
      ) : (
        <IconTile
          icon={recruitment ? Briefcase : GraduationCap}
          tone={recruitment ? subjectTone.application : subjectTone.practice}
        />
      )}
      <div className="min-w-0 space-y-1.5">
        <Link
          data-row-link
          href={routes.reports.detail(item.id)}
          aria-label={t("openReport", { title })}
          className="block rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span
            className={cn(
              "font-semibold [overflow-wrap:anywhere]",
              repeated && "sr-only",
            )}
          >
            {title}
          </span>
          {repeated && (
            <time dateTime={item.started_at} className="font-medium">
              {started}
            </time>
          )}
        </Link>
        {(!repeated || chip) && (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm text-muted-foreground">
            {!repeated && (
              <>
                <Badge
                  className={
                    recruitment
                      ? "bg-tone-peach-soft text-tone-peach"
                      : "bg-brand-secondary text-brand-secondary-foreground"
                  }
                >
                  {t(`types.${item.type}`)}
                </Badge>
                <time dateTime={item.started_at} className="tabular-nums">
                  {started}
                </time>
              </>
            )}
            {chip && (
              <Badge
                data-testid="history-end-reason"
                className={cn("gap-1.5", chip.tone)}
              >
                <chip.icon aria-hidden />
                {t(`endReason.${reason}`)}
              </Badge>
            )}
          </div>
        )}
      </div>
      <div className="max-md:order-last max-md:col-start-2 max-md:col-end-4">
        <HistoryResult item={item} />
      </div>
      <div className="flex justify-end max-md:order-last max-md:col-start-2 max-md:col-end-4 max-md:justify-start max-md:empty:hidden">
        {item.status === "in_progress" ? (
          <Button asChild className="h-10 px-4">
            <Link href={routes.interviews.room(item.id)}>{t("continue")}</Link>
          </Button>
        ) : item.application_id ? (
          <Button asChild variant="outline" className="h-10 px-4">
            <Link href={routes.application(item.application_id)}>
              {t("application")}
            </Link>
          </Button>
        ) : null}
      </div>
      <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
    </li>
  );
}

// What came out of it: the score of a practice, else where it stands. A finished recruitment interview has no score to
// show, and that it is finished is the normal case, so it stays quiet. That its evaluation failed is not the
// Candidate's to see: it reads as finished.
function HistoryResult({ item }: { item: HistoryItem }) {
  const t = useTranslations("candidate.history");
  const fmt = useFormatters();
  const submitted = item.type === "recruitment" && item.status === "failed";
  if (item.status !== "completed" && !submitted)
    return <HistoryStatusBadge status={item.status} />;
  if (item.type === "practice" && item.score !== null)
    return (
      <ScoreMeter
        value={item.score}
        label={t("scoreValue", { score: formatScore(item.score, fmt.number) })}
      />
    );
  return (
    <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
      <CheckCircle2 aria-hidden className="size-4 shrink-0" />
      {item.type === "practice"
        ? t(item.score_outcome === "withheld" ? "scoreWithheld" : "noScore")
        : t("status.completed")}
    </span>
  );
}

function HistoryStatusBadge({
  status,
}: {
  status: Exclude<HistoryItem["status"], "completed">;
}) {
  const t = useTranslations("candidate.history");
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
        className="h-6 gap-1.5 border-transparent bg-brand-secondary px-2.5 text-brand-secondary-foreground"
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

function HistorySkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-2">
      <Skeleton className="h-5 w-24" />
      {Array.from({ length: 6 }, (_, index) => (
        <Skeleton key={index} className="h-20 rounded-2xl" />
      ))}
    </div>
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
