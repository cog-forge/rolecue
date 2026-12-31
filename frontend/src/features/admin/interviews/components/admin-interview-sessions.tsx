"use client";

import { useTranslations } from "next-intl";
import { Mic, RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { TableSkeleton } from "@/components/ui/skeleton-presets";
import { Button } from "@/components/ui/button";
import { DataPanel, PanelPagination } from "@/components/data-table/data-panel";
import { FilterBar, FilterDropdown } from "@/components/data-table/filter-bar";
import {
  FilterPills,
  type FilterPillItem,
} from "@/components/data-table/panel-controls";
import { cn } from "@/lib/utils";
import {
  ADMIN_INTERVIEWS_PAGE_SIZE,
  type InterviewType,
} from "../api/interviews";
import { useAdminInterviews } from "../hooks/use-admin-interviews";
import { InterviewsTable } from "./interviews-table";

export function AdminInterviewSessions() {
  const tCommon = useTranslations("common");
  const t = useTranslations("admin.interviews");
  const types = useTranslations("admin.interviews.type");
  const {
    list,
    query,
    labels,
    denied,
    filterType,
    filterCandidate,
    filterJobPosting,
    clearFilters,
    changePage,
  } = useAdminInterviews();
  const total = list.data?.total ?? 0;
  const filtered =
    query.type !== null || !!query.candidateId || !!query.jobPostingId;
  const rows = list.data?.items ?? [];

  const pills: FilterPillItem[] = [];
  if (query.candidateId)
    pills.push({
      id: "candidate",
      label: t("filters.candidate", {
        // After a reload the name is read back from the filtered rows.
        name: labels.candidate ?? (rows[0]?.owner.name || t("table.noName")),
      }),
      removeLabel: t("filters.removeCandidate"),
      onRemove: () => filterCandidate(null, null),
    });
  if (query.jobPostingId)
    pills.push({
      id: "posting",
      label: t("filters.jobPosting", {
        title:
          labels.jobPosting ??
          rows[0]?.job_posting?.title ??
          t("table.noPosting"),
      }),
      removeLabel: t("filters.removeJobPosting"),
      onRemove: () => filterJobPosting(null, null),
    });

  return (
    <section
      className="w-full min-w-0 space-y-6"
      aria-label={t("sessions.label")}
    >
      <PageHeader
        title={t("sessions.title")}
        description={t("sessions.description")}
        actions={
          !denied ? (
            <Button
              variant="outline"
              className="h-10 rounded-full px-4"
              disabled={list.isFetching}
              aria-busy={list.isFetching}
              onClick={() => void list.refetch()}
            >
              <RefreshCw
                className={cn(
                  "size-4",
                  list.isFetching && "motion-safe:animate-spin",
                )}
                aria-hidden
              />
              {t("sessions.refresh")}
            </Button>
          ) : undefined
        }
      />
      {denied ? (
        <ErrorState
          title={t("accessDenied.title")}
          description={t("accessDenied.message")}
          onRetry={() => void list.refetch()}
          isRetrying={list.isFetching}
          retryLabel={t("accessDenied.retry")}
        />
      ) : (
        <DataPanel
          toolbar={
            <FilterBar
              label={t("filters.type")}
              segments={
                <FilterDropdown<InterviewType | "all">
                  label={t("filters.type")}
                  rest="all"
                  value={query.type ?? "all"}
                  disabled={list.isFetching}
                  onChange={(value) =>
                    filterType(value === "all" ? null : value)
                  }
                  options={[
                    { id: "all", label: t("filters.allTypes") },
                    { id: "practice", label: types("practice") },
                    { id: "recruitment", label: types("recruitment") },
                  ]}
                />
              }
              count={
                list.isFetching
                  ? t("sessions.loading")
                  : t("sessions.count", { total, filtered: String(filtered) })
              }
              actions={
                pills.length > 0 ? <FilterPills items={pills} /> : undefined
              }
            />
          }
          footer={
            <PanelPagination
              page={query.page}
              pageSize={ADMIN_INTERVIEWS_PAGE_SIZE}
              total={total}
              disabled={list.isFetching}
              label={t("sessions.paginationLabel")}
              onPageChange={changePage}
            />
          }
        >
          {list.error && (
            <ErrorState
              variant="inline"
              description={t("sessions.loadFailed")}
              onRetry={() => void list.refetch()}
              isRetrying={list.isFetching}
              retryLabel={tCommon("actions.retry")}
            />
          )}
          {list.isPending ? (
            <TableSkeleton label={t("sessions.loadingLabel")} />
          ) : rows.length ? (
            <InterviewsTable
              rows={rows}
              onFilterCandidate={(row) =>
                filterCandidate(
                  row.owner.id,
                  row.owner.name || t("table.noName"),
                )
              }
              onFilterJobPosting={(row) =>
                row.job_posting &&
                filterJobPosting(row.job_posting.id, row.job_posting.title)
              }
            />
          ) : (
            !list.error && (
              <EmptyState
                variant="plain"
                icons={[Mic]}
                title={
                  filtered
                    ? t("sessions.emptyFilteredTitle")
                    : t("sessions.emptyTitle")
                }
                description={
                  filtered
                    ? t("sessions.emptyFilteredHint")
                    : t("sessions.emptyHint")
                }
                onResetFilters={filtered ? clearFilters : undefined}
              />
            )
          )}
        </DataPanel>
      )}
    </section>
  );
}
