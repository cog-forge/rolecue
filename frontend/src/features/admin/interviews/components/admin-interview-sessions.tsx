"use client";

import { EmptyState } from "@/components/ui/empty-state";
import { TableSkeleton } from "@/components/ui/skeleton-presets";
import { ErrorState } from "@/components/ui/error-state";

import { useTranslations } from "next-intl";
import { RefreshCw, Mic } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataPanel, PanelPagination } from "@/components/data-table/data-panel";
import {
  FilterChips,
  FilterPills,
  type FilterPillItem,
} from "@/components/data-table/panel-controls";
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
        name: labels.candidate ?? t("table.noName"),
      }),
      removeLabel: t("filters.removeCandidate"),
      onRemove: () => filterCandidate(null, null),
    });
  if (query.jobPostingId)
    pills.push({
      id: "posting",
      label: t("filters.jobPosting", {
        title: labels.jobPosting ?? t("table.noPosting"),
      }),
      removeLabel: t("filters.removeJobPosting"),
      onRemove: () => filterJobPosting(null, null),
    });

  return (
    <section className="min-w-0 space-y-7" aria-label={t("sessions.label")}>
      <header className="space-y-2">
        <p className="text-xs font-semibold tracking-[0.14em] text-workspace-accent uppercase">
          {t("eyebrow")}
        </p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {t("sessions.title")}
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {t("sessions.description")}
        </p>
      </header>
      {denied ? (
        <div className="space-y-3 rounded-xl border p-5">
          <p role="alert">{t("accessDenied.message")}</p>
          <Button
            variant="outline"
            className="h-11"
            disabled={list.isFetching}
            onClick={() => void list.refetch()}
          >
            {t("accessDenied.retry")}
          </Button>
        </div>
      ) : (
        <DataPanel
          icon={Mic}
          summary={
            list.isFetching
              ? t("sessions.loading")
              : t("sessions.count", { total, filtered: String(filtered) })
          }
          actions={
            <Button
              variant="ghost"
              className="h-10"
              disabled={list.isFetching}
              onClick={() => void list.refetch()}
            >
              <RefreshCw className="size-4" aria-hidden />
              {t("sessions.refresh")}
            </Button>
          }
          toolbar={
            <>
              <FilterChips<InterviewType | "all">
                label={t("filters.type")}
                value={query.type ?? "all"}
                disabled={list.isFetching}
                onChange={(value) => filterType(value === "all" ? null : value)}
                options={[
                  { id: "all", label: t("filters.allTypes") },
                  { id: "practice", label: types("practice") },
                  { id: "recruitment", label: types("recruitment") },
                ]}
              />
              {pills.length ? (
                <FilterPills items={pills} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t("filters.hint")}
                </p>
              )}
            </>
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
              />
            )
          )}
        </DataPanel>
      )}
    </section>
  );
}
