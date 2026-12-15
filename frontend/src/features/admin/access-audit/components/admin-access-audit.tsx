"use client";

import { EmptyState } from "@/components/ui/empty-state";
import { TableSkeleton } from "@/components/ui/skeleton-presets";
import { ErrorState } from "@/components/ui/error-state";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import {
  FileText,
  RefreshCw,
  ScanSearch,
  ScrollText,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { cn } from "@/lib/utils";
import type { DataTableColumn } from "@/components/data-table/data-table";
import {
  DataPanel,
  PanelPagination,
  PanelTable,
} from "@/components/data-table/data-panel";
import {
  FilterPills,
  PersonCell,
  StatusBadge,
  type FilterPillItem,
} from "@/components/data-table/panel-controls";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  ACCESS_AUDIT_PAGE_SIZE,
  accessAuditKeys,
  initialAccessAuditQuery,
  isAccessAuditDenied,
  listAccessAudit,
  type AccessAuditEntry,
  type AccessAuditQuery,
} from "../api/access-audit";

// The names behind an active filter, kept so the pill reads as a name and never as an ID.
type FilterLabels = { recruiter: string | null; application: string | null };
const noLabels: FilterLabels = { recruiter: null, application: null };

// KAN-296: who read a recording or a transcript, and when. Admin only; the content itself is never shown.
export function AdminAccessAudit() {
  const tCommon = useTranslations("common");
  const t = useTranslations("admin.accessAudit");
  const fmt = useFormatters();
  const viewer = useSessionUser();
  const [query, setQuery] = useState<AccessAuditQuery>(initialAccessAuditQuery);
  const [labels, setLabels] = useState<FilterLabels>(noLabels);
  const list = useQuery({
    queryKey: accessAuditKeys.list(viewer.id, query),
    queryFn: ({ signal }) => listAccessAudit(query, signal),
    enabled: viewer.role === "admin",
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
  const denied = isAccessAuditDenied(list.error);
  const rows = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  const filtered = query.recruiterId !== null || query.applicationId !== null;

  const filterRecruiter = (entry: AccessAuditEntry) => {
    setQuery((current) => ({
      ...current,
      page: 1,
      recruiterId: entry.recruiter_id,
    }));
    setLabels((current) => ({
      ...current,
      recruiter: entry.recruiter_name ?? t("unknown.recruiter"),
    }));
  };
  const filterApplication = (entry: AccessAuditEntry) => {
    setQuery((current) => ({
      ...current,
      page: 1,
      applicationId: entry.application_id,
    }));
    setLabels((current) => ({
      ...current,
      application: entry.candidate_name ?? t("unknown.candidate"),
    }));
  };

  const clearFilters = () => {
    setQuery(initialAccessAuditQuery);
    setLabels(noLabels);
  };

  const pills: FilterPillItem[] = [];
  if (query.recruiterId !== null)
    pills.push({
      id: "recruiter",
      label: t("filters.recruiter", {
        name: labels.recruiter ?? t("unknown.recruiter"),
      }),
      removeLabel: t("filters.removeRecruiter"),
      onRemove: () => {
        setQuery((current) => ({ ...current, page: 1, recruiterId: null }));
        setLabels((current) => ({ ...current, recruiter: null }));
      },
    });
  if (query.applicationId !== null)
    pills.push({
      id: "application",
      label: t("filters.candidate", {
        name: labels.application ?? t("unknown.candidate"),
      }),
      removeLabel: t("filters.removeCandidate"),
      onRemove: () => {
        setQuery((current) => ({ ...current, page: 1, applicationId: null }));
        setLabels((current) => ({ ...current, application: null }));
      },
    });

  const columns: DataTableColumn<AccessAuditEntry>[] = [
    {
      id: "recruiter",
      header: t("table.recruiter"),
      cell: (row) => {
        const name = row.recruiter_name ?? t("unknown.recruiter");
        return (
          <PersonCell
            id={row.recruiter_id}
            name={name}
            subtitle={row.recruiter_email}
            filterLabel={t("filters.showRecruiter", { name })}
            onFilter={() => filterRecruiter(row)}
          />
        );
      },
    },
    {
      id: "action",
      header: t("table.action"),
      cell: (row) => (
        <StatusBadge
          tone={row.action === "recording_view" ? "outline" : "neutral"}
        >
          {row.action === "recording_view" ? (
            <Video aria-hidden />
          ) : row.action === "video_analysis_view" ? (
            <ScanSearch aria-hidden />
          ) : (
            <FileText aria-hidden />
          )}
          {t(`action.${row.action}`)}
        </StatusBadge>
      ),
    },
    {
      id: "candidate",
      header: t("table.candidate"),
      cell: (row) => {
        const name = row.candidate_name ?? t("unknown.candidate");
        return (
          <div className="flex min-w-0 max-w-64 flex-col">
            <button
              type="button"
              title={t("filters.showCandidate", { name })}
              aria-label={t("filters.showCandidate", { name })}
              onClick={() => filterApplication(row)}
              className="cursor-pointer truncate rounded-sm text-left font-medium underline-offset-4 transition-colors hover:text-brand-primary-ink hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {name}
            </button>
            <span className="truncate text-xs text-muted-foreground">
              {row.job_posting_title ?? t("unknown.posting")}
            </span>
          </div>
        );
      },
    },
    {
      id: "time",
      header: t("table.time"),
      className: "whitespace-nowrap text-xs text-muted-foreground tabular-nums",
      cell: (row) => (
        <time dateTime={row.created_at}>
          {fmt.date(row.created_at, "moment")}
        </time>
      ),
    },
  ];

  return (
    <section className="min-w-0 space-y-6" aria-label={t("label")}>
      <PageHeader title={t("title")} description={t("description")} />
      {denied ? (
        <ErrorState
          statusCode={403}
          description={t("accessDenied.message")}
          onRetry={() => void list.refetch()}
          isRetrying={list.isFetching}
          retryLabel={t("accessDenied.retry")}
        />
      ) : (
        <DataPanel
          icon={ScrollText}
          summary={
            list.isFetching
              ? t("loading")
              : t("count", { total, filtered: String(filtered) })
          }
          actions={
            <Button
              variant="outline"
              className="h-10"
              disabled={list.isFetching}
              onClick={() => void list.refetch()}
            >
              <RefreshCw
                className={cn(
                  "size-4",
                  list.isFetching && "motion-safe:animate-spin",
                )}
                aria-hidden
              />
              {t("refresh")}
            </Button>
          }
          toolbar={
            pills.length ? (
              <FilterPills items={pills} />
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("filters.hint")}
              </p>
            )
          }
          footer={
            <PanelPagination
              page={query.page}
              pageSize={ACCESS_AUDIT_PAGE_SIZE}
              total={total}
              disabled={list.isFetching}
              label={t("paginationLabel")}
              onPageChange={(page) =>
                setQuery((current) => ({ ...current, page }))
              }
            />
          }
        >
          {list.error && (
            <ErrorState
              variant="inline"
              description={t("loadFailed")}
              onRetry={() => void list.refetch()}
              isRetrying={list.isFetching}
              retryLabel={tCommon("actions.retry")}
            />
          )}
          {list.isPending ? (
            <TableSkeleton label={t("loadingLabel")} />
          ) : rows.length ? (
            <PanelTable
              rows={rows}
              columns={columns}
              getRowId={(row) => row.id}
              label={t("table.label")}
            />
          ) : (
            !list.error && (
              <EmptyState
                variant="plain"
                icons={[ScrollText]}
                title={filtered ? t("emptyFilteredTitle") : t("emptyTitle")}
                description={filtered ? t("emptyFilteredHint") : t("emptyHint")}
                action={
                  filtered
                    ? {
                        label: t("filters.clear"),
                        onClick: clearFilters,
                        variant: "outline",
                      }
                    : undefined
                }
              />
            )
          )}
        </DataPanel>
      )}
    </section>
  );
}
