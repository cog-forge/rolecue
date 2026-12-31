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
import { useSessionUser } from "@/features/auth/components/session-gate";
import { Notice } from "@/features/recruiter/job-postings/components/notice";
import { isAccessDenied } from "@/features/recruiter/job-postings/utils/api-error";
import { getRecruiterOverview, overviewKeys } from "../api/overview";
import {
  defaultRangeDays,
  MAX_RANGE_DAYS,
  type OverviewRange,
} from "../schemas/overview-schema";
import { ActivityCard } from "./activity-card";
import { PipelineCard } from "./pipeline-card";
import { TopPostingsCard } from "./top-postings-card";
import { AccountUsageCard } from "@/features/analytics/components/account-usage-card";

// Figures go stale while the Recruiter works elsewhere, so they refresh when the tab regains focus.
const queryOptions = { refetchOnWindowFocus: true, retry: false } as const;

// The Recruiter's home: how the last period went against the one before it and what is moving in the pipeline.
export function RecruiterDashboard() {
  const t = useTranslations("recruiter.dashboard");
  const tCommon = useTranslations("common");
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
  const denied = isAccessDenied(overview.error);
  useEffect(() => {
    // A role or lock change shows up as 401/403; let the session gate re-check access.
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);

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
            orderError={t("window.orderError")}
            boundsError={t("window.boundsError")}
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
          {/* The activity chart, or why it is missing, beside where applications stand. */}
          {data ? (
            <>
              {/* Older figures may stay on screen, but never without saying the reload failed. */}
              {overview.isError && (
                <div className="md:col-span-6 xl:col-span-12">
                  <ErrorState
                    variant="inline"
                    description={t("loadFailed")}
                    onRetry={() => void overview.refetch()}
                    isRetrying={overview.isFetching}
                    retryLabel={tCommon("actions.tryAgain")}
                  />
                </div>
              )}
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
  orderError,
  boundsError,
  range,
  onChange,
}: {
  label: string;
  fromLabel: string;
  toLabel: string;
  orderError: string;
  boundsError: string;
  range: OverviewRange;
  onChange: (range: OverviewRange) => void;
}) {
  const today = dayKey(daysAgo(0));
  const earliest = dayKey(daysAgo(MAX_RANGE_DAYS - 1));
  // min and max only limit the calendar popup: a typed date can still be outside them. The fields keep
  // what was typed, and the chart keeps the last valid range until both dates make sense.
  const [draft, setDraft] = useState(range);
  const problem =
    draft.from > draft.to
      ? orderError
      : draft.from < earliest || draft.to > today
        ? boundsError
        : null;
  const change = (next: OverviewRange) => {
    setDraft(next);
    if (next.from <= next.to && next.from >= earliest && next.to <= today)
      onChange(next);
  };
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
          value={draft.from}
          min={earliest}
          max={draft.to}
          onChange={(e) =>
            e.target.value && change({ ...draft, from: e.target.value })
          }
          className="h-9 w-40 text-sm text-foreground"
        />
      </label>
      <label className="grid gap-1">
        {toLabel}
        <Input
          type="date"
          value={draft.to}
          min={draft.from}
          max={today}
          onChange={(e) =>
            e.target.value && change({ ...draft, to: e.target.value })
          }
          className="h-9 w-40 text-sm text-foreground"
        />
      </label>
      {problem && (
        <p role="alert" className="w-full text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}
