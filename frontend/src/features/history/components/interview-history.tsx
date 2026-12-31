"use client";

import { useEffect, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Briefcase, GraduationCap, Play, Search } from "lucide-react";
import { ArrowButton } from "@/components/ui/arrow-button";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { PageHeader } from "@/components/layout/page-header";
import { DataPanel, PanelPagination } from "@/components/data-table/data-panel";
import { FilterBar } from "@/components/data-table/filter-bar";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import type { ReportType } from "@/features/report/schemas/report-schema";
import { ANY_TIME } from "@/lib/date-range";
import {
  historyKeys,
  listInterviewHistory,
  listPracticeRoles,
} from "../api/history";
import {
  HISTORY_PAGE_SIZE,
  PRACTICE_ROLES_PAGE_SIZE,
} from "../schemas/history-schema";
import { isAccessDenied } from "../utils/api-status";
import {
  historyHref,
  parseHistoryFilters,
  type HistoryFilters,
} from "../utils/history-params";
import { CompanyInterviews } from "./company-interviews";
import { PracticeRoles } from "./practice-roles";

// The Candidate's own interviews: practice grouped by role on one tab, company interviews on the other. The tab, the
// period and the page come from the URL, so reload and back keep the view.
export function InterviewHistory() {
  const t = useTranslations("candidate.history");
  const user = useSessionUser();
  const cache = useQueryClient();
  const filters = parseHistoryFilters(useSearchParams());
  const range = filters.range ?? ANY_TIME;
  const practice = filters.type === "practice";

  // Both load, each tab shows how many interviews the other one holds. The hidden one stays on its first page.
  const rolesFilters = { range, page: practice ? filters.page : 1 };
  const roles = useQuery({
    queryKey: historyKeys.roles(user.id, rolesFilters),
    queryFn: ({ signal }) => listPracticeRoles(rolesFilters, signal),
    refetchOnMount: "always",
    retry: false,
    placeholderData: keepPreviousData,
  });
  const companyFilters: HistoryFilters = {
    type: "recruitment",
    range,
    page: practice ? 1 : filters.page,
  };
  const company = useQuery({
    queryKey: historyKeys.list(user.id, companyFilters),
    queryFn: ({ signal }) => listInterviewHistory(companyFilters, signal),
    refetchOnMount: "always",
    retry: false,
    placeholderData: keepPreviousData,
  });

  const denied = isAccessDenied(roles.error) || isAccessDenied(company.error);
  useEffect(() => {
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);

  // The URL changes at once, without waiting for the server to render the route again, so the tab and the
  // skeleton react to the click itself.
  const go = (next: Partial<HistoryFilters>) => {
    const href = historyHref({ type: filters.type, range, page: 1, ...next });
    // A tab reports its click and then its focus: the same address twice would need Back twice.
    if (href === window.location.pathname + window.location.search) return;
    window.history.pushState(null, "", href);
  };
  const panel = { filters, go };

  return (
    <section className="w-full space-y-6">
      <PageHeader title={t("heading")} />
      {denied ? (
        <ErrorState title={t("denied")} description={t("checking")} />
      ) : (
        <SlidingTabs
          bleed
          aria-label={t("tabs.label")}
          value={filters.type}
          onValueChange={(type) => go({ type: type as ReportType })}
          tabs={[
            {
              value: "practice",
              label: (
                <TabLabel
                  text={t("tabs.practice")}
                  count={roles.data?.session_total}
                />
              ),
              content: (
                <HistoryPanel
                  {...panel}
                  query={roles}
                  total={roles.data?.total ?? 0}
                  pageSize={PRACTICE_ROLES_PAGE_SIZE}
                  summary={t("roles", { count: roles.data?.total ?? 0 })}
                  empty={
                    <EmptyState
                      variant="plain"
                      icons={[GraduationCap]}
                      cue="hello"
                      title={t("emptyPractice")}
                      description={t("emptyPracticeText")}
                      action={{
                        label: t("startPractice"),
                        href: routes.interviews.root,
                        icon: Play,
                      }}
                    />
                  }
                >
                  <PracticeRoles
                    // Another page or period is another list, whose first role starts open.
                    key={JSON.stringify(rolesFilters)}
                    roles={roles.data?.items ?? []}
                    range={range}
                  />
                </HistoryPanel>
              ),
            },
            {
              value: "recruitment",
              label: (
                <TabLabel
                  text={t("tabs.recruitment")}
                  count={company.data?.total}
                />
              ),
              content: (
                <HistoryPanel
                  {...panel}
                  query={company}
                  total={company.data?.total ?? 0}
                  pageSize={HISTORY_PAGE_SIZE}
                  summary={t("summary", { total: company.data?.total ?? 0 })}
                  empty={
                    <EmptyState
                      variant="plain"
                      icons={[Briefcase]}
                      cue="hello"
                      title={t("emptyRecruitment")}
                      description={t("emptyRecruitmentText")}
                      action={{
                        label: t("findJobs"),
                        href: routes.jobs,
                        icon: Search,
                      }}
                    />
                  }
                >
                  <CompanyInterviews items={company.data?.items ?? []} />
                </HistoryPanel>
              ),
            },
          ]}
        />
      )}
    </section>
  );
}

function TabLabel({ text, count }: { text: string; count?: number }) {
  return (
    <>
      {`${text} `}
      {/* The room for the number is kept while it loads, so the tabs do not move. */}
      <span className="min-w-7 rounded-full bg-muted px-2 py-0.5 text-center text-xs font-semibold text-muted-foreground tabular-nums in-data-active:bg-brand-secondary in-data-active:text-brand-secondary-foreground">
        {count ?? "\u00a0"}
      </span>
    </>
  );
}

/** What both tabs share: the period, the count, the pages and the states around the list. */
function HistoryPanel({
  filters,
  go,
  query,
  total,
  pageSize,
  summary,
  empty,
  children,
}: {
  filters: HistoryFilters;
  go: (next: Partial<HistoryFilters>) => void;
  query: {
    isPending: boolean;
    isPlaceholderData: boolean;
    isError: boolean;
    isFetching: boolean;
    data?: { items: unknown[] };
    refetch: () => unknown;
  };
  total: number;
  pageSize: number;
  summary: string;
  /** Shown when there is nothing at all, whatever the period. */
  empty: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("candidate.history");
  const range = filters.range ?? ANY_TIME;
  const loading = query.isPending || query.isPlaceholderData;
  if (query.isError)
    return (
      <ErrorState
        title={t("error")}
        description={t("tryLater")}
        onRetry={() => void query.refetch()}
        retryLabel={t("retry")}
        isRetrying={query.isFetching}
      />
    );
  const blank = !loading && query.data?.items.length === 0;
  return (
    <DataPanel
      toolbar={
        <FilterBar
          label={t("period")}
          count={loading ? null : summary}
          actions={
            <DateRangePicker
              label={t("period")}
              placeholder={t("choosePeriod")}
              value={range}
              onChange={(next) => go({ range: next })}
            />
          }
        />
      }
      footer={
        // One page needs no pages; a page past the end still offers the way back.
        total > pageSize && (
          <PanelPagination
            page={filters.page}
            pageSize={pageSize}
            total={total}
            disabled={loading}
            label={t("pagination")}
            onPageChange={(page) => go({ page })}
          />
        )
      }
    >
      {loading ? (
        <div role="status" aria-label={t("loading")} className="space-y-3">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-20 rounded-2xl" />
          ))}
        </div>
      ) : blank && filters.page > 1 ? (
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
      ) : blank && (range.from || range.to) ? (
        <EmptyState
          variant="plain"
          cue="think"
          title={t("emptyPeriod")}
          description=""
          onResetFilters={() => go({ range: ANY_TIME })}
        />
      ) : blank ? (
        empty
      ) : (
        children
      )}
    </DataPanel>
  );
}
