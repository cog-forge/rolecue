"use client";

import { useEffect, useState } from "react";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { BentoGrid } from "@/components/ui/bento-grid";
import { CapacityNotice } from "@/features/recruiter/question-bank-v2/components/capacity-notice";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  applicationSearch,
  defaultApplicationFilters,
} from "@/features/recruiter/applications/utils/application-filters";
import { formatDeadline } from "@/features/recruiter/applications/utils/application-dates";
import { Notice } from "@/features/recruiter/job-postings/components/notice";
import { isAccessDenied } from "@/features/recruiter/job-postings/utils/api-error";
import {
  defaultListFilters,
  listSearch,
  type ListStatus,
} from "@/features/recruiter/job-postings/utils/list-filters";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  countPendingApplications,
  countPostings,
  dashboardKeys,
  summarizeDeadlines,
} from "../api/dashboard";
import { getRecruiterOverview, overviewKeys } from "../api/overview";
import {
  defaultRangeDays,
  MAX_RANGE_DAYS,
  type OverviewRange,
} from "../schemas/overview-schema";
import { ActivityCard } from "./activity-card";
import { AttentionCard, type TodoRowProps } from "./attention-card";
import { PipelineCard } from "./pipeline-card";
import { TopPostingsCard } from "./top-postings-card";
import { AccountUsageCard } from "@/features/analytics/components/account-usage-card";

const postingsHref = (status: ListStatus) =>
  `${routes.recruiter.jobPostings}${listSearch({ ...defaultListFilters, status })}`;
const inboxHref = (status: "pending" | "interview_eligible") =>
  `${routes.recruiter.applications}${applicationSearch({ ...defaultApplicationFilters, status })}`;

// Counts go stale while the Recruiter works elsewhere, so they refresh when the tab regains focus.
const queryOptions = { refetchOnWindowFocus: true, retry: false } as const;

function usePostingCount(status: ListStatus) {
  const user = useSessionUser();
  return useQuery({
    queryKey: dashboardKeys.postings(user.id, status),
    queryFn: ({ signal }) => countPostings(status, signal),
    ...queryOptions,
  });
}

// The Recruiter's home: the work that needs them now, then how the last period went against the one before it
// and what is moving in the pipeline.
export function RecruiterDashboard() {
  const t = useTranslations("recruiter.dashboard");
  const tCommon = useTranslations("common");
  const fmt = useFormatters();
  const user = useSessionUser();
  const cache = useQueryClient();
  const [range, setRange] = useState<OverviewRange>(() => ({
    from: dayKey(daysAgo(defaultRangeDays - 1)),
    to: dayKey(daysAgo(0)),
  }));
  const overview = useQuery({
    queryKey: overviewKeys.window(user.id, range),
    queryFn: ({ signal }) => getRecruiterOverview(range, signal),
    placeholderData: keepPreviousData,
    ...queryOptions,
  });
  const pending = useQuery({
    queryKey: dashboardKeys.applications(user.id, "pending"),
    queryFn: ({ signal }) => countPendingApplications(signal),
    ...queryOptions,
  });
  const deadlines = useQuery({
    queryKey: dashboardKeys.deadlines(user.id),
    queryFn: ({ signal }) => summarizeDeadlines(signal),
    ...queryOptions,
  });
  const rejected = usePostingCount("rejected");
  const unfunded = usePostingCount("approved");
  const drafts = usePostingCount("draft");

  const todos: TodoRowProps[] = [
    {
      id: "pending",
      query: pending,
      title: t("todo.pending.title"),
      description: t("todo.pending.description"),
      action: t("todo.pending.action"),
      loading: t("todo.pending.loading"),
      href: inboxHref("pending"),
    },
    {
      id: "deadlines",
      query: deadlines,
      title: t("todo.deadlines.title"),
      description: t("todo.deadlines.description"),
      action: t("todo.deadlines.action"),
      loading: t("todo.deadlines.loading"),
      href: inboxHref("interview_eligible"),
      explain: (todo) =>
        [
          todo.detail &&
            t("todo.deadlines.earliest", {
              date: formatDeadline(todo.detail, fmt),
            }),
          todo.atLeast && t("todo.deadlines.partial"),
        ]
          .filter(Boolean)
          .join(" "),
    },
    {
      id: "rejected",
      query: rejected,
      title: t("todo.rejected.title"),
      description: t("todo.rejected.description"),
      action: t("todo.rejected.action"),
      loading: t("todo.rejected.loading"),
      href: postingsHref("rejected"),
    },
    {
      id: "unfunded",
      query: unfunded,
      title: t("todo.unfunded.title"),
      description: t("todo.unfunded.description"),
      action: t("todo.unfunded.action"),
      loading: t("todo.unfunded.loading"),
      href: postingsHref("approved"),
    },
    {
      id: "drafts",
      query: drafts,
      title: t("todo.drafts.title"),
      description: t("todo.drafts.description"),
      action: t("todo.drafts.action"),
      loading: t("todo.drafts.loading"),
      href: postingsHref("draft"),
    },
  ];

  const denied = [...todos.map((todo) => todo.query), overview].some((query) =>
    isAccessDenied(query.error),
  );
  useEffect(() => {
    // A role or lock change shows up as 401/403; let the session gate re-check access.
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);

  // "All caught up" is only claimed when every count loaded and is exactly zero.
  const allClear = todos.every(
    ({ query }) =>
      query.isSuccess && query.data.count === 0 && !query.data.atLeast,
  );

  const data = overview.data;

  return (
    <section className="w-full space-y-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <RangePicker
            label={t("window.label")}
            fromLabel={t("window.from")}
            toLabel={t("window.to")}
            range={range}
            onChange={setRange}
          />
        }
      />

      {!denied && <CapacityNotice alertsOnly />}

      {denied ? (
        <Notice role="alert" tone="locked" title={t("denied.title")}>
          <p className="text-muted-foreground">{t("denied.description")}</p>
        </Notice>
      ) : (
        <BentoGrid>
          {/* What needs the Recruiter comes first; it stays mounted while the figures load or fail. */}
          <AttentionCard
            todos={todos}
            allClear={allClear}
            className="md:col-span-6 xl:col-span-12"
          />
          {/* The activity chart, or why it is missing, beside where applications stand. */}
          {data ? (
            <>
              <ActivityCard
                overview={data}
                className="md:col-span-6 xl:col-span-8"
              />
              <PipelineCard
                overview={data}
                className="md:col-span-6 xl:col-span-4"
              />
              <TopPostingsCard
                overview={data}
                className="md:col-span-6 xl:col-span-12"
              />
            </>
          ) : overview.isError ? (
            <div className="md:col-span-6 xl:col-span-12">
              <ErrorState
                variant="inline"
                description={t("loadFailed")}
                onRetry={() => void overview.refetch()}
                isRetrying={overview.isFetching}
                retryLabel={tCommon("actions.tryAgain")}
              />
            </div>
          ) : (
            <>
              <Skeleton className="h-80 rounded-3xl md:col-span-6 xl:col-span-8" />
              <Skeleton className="h-80 rounded-3xl md:col-span-6 xl:col-span-4" />
            </>
          )}
          {!data && !overview.isError && (
            <div role="status" className="sr-only">
              {t("loading")}
            </div>
          )}
        </BentoGrid>
      )}
      {!denied && <AccountUsageCard />}
    </section>
  );
}

const DAY_MS = 86_400_000;
const todayStart = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const daysAgo = (n: number) => new Date(todayStart() - n * DAY_MS);
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayTime = (key: string) => new Date(`${key}T00:00:00`).getTime();
const inclusiveDays = (range: OverviewRange) =>
  Math.round((dayTime(range.to) - dayTime(range.from)) / DAY_MS) + 1;

// From and to are calendar days, both included; the earlier one can never pass the later one, and the
// range stays inside what the API accepts.
function RangePicker({
  label,
  fromLabel,
  toLabel,
  range,
  onChange,
}: {
  label: string;
  fromLabel: string;
  toLabel: string;
  range: OverviewRange;
  onChange: (range: OverviewRange) => void;
}) {
  const today = dayKey(daysAgo(0));
  const earliest = dayKey(daysAgo(MAX_RANGE_DAYS - 1));
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap items-end gap-2 text-xs font-medium text-muted-foreground"
    >
      <label className="grid gap-1">
        {fromLabel}
        <Input
          type="date"
          value={range.from}
          min={earliest}
          max={range.to}
          onChange={(e) =>
            e.target.value && onChange({ ...range, from: e.target.value })
          }
          className="h-9 w-40 text-sm text-foreground"
        />
      </label>
      <label className="grid gap-1">
        {toLabel}
        <Input
          type="date"
          value={range.to}
          min={range.from}
          max={today}
          onChange={(e) =>
            e.target.value && onChange({ ...range, to: e.target.value })
          }
          className="h-9 w-40 text-sm text-foreground"
        />
      </label>
    </div>
  );
}
