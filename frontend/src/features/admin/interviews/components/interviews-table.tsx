import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowUpRight } from "lucide-react";
import type { DataTableColumn } from "@/components/data-table/data-table";
import { PanelTable } from "@/components/data-table/data-panel";
import {
  PersonCell,
  StatusBadge,
} from "@/components/data-table/panel-controls";
import { routes } from "@/config/routes";
import type { AdminInterviewRow } from "../api/interviews";

export function InterviewsTable({
  rows,
  onFilterCandidate,
  onFilterJobPosting,
}: {
  rows: AdminInterviewRow[];
  onFilterCandidate: (row: AdminInterviewRow) => void;
  onFilterJobPosting: (row: AdminInterviewRow) => void;
}) {
  const t = useTranslations("admin.interviews.table");
  const types = useTranslations("admin.interviews.type");
  const values = useTranslations("admin.interviews.values");
  const ownerName = (row: AdminInterviewRow) => row.owner.name || t("noName");
  const columns: DataTableColumn<AdminInterviewRow>[] = [
    {
      id: "owner",
      header: t("owner"),
      cell: (row) => (
        <PersonCell
          id={row.owner.id}
          name={ownerName(row)}
          subtitle={row.owner.email}
          filterLabel={t("showOwner", { name: ownerName(row) })}
          onFilter={() => onFilterCandidate(row)}
        />
      ),
    },
    {
      id: "interview",
      header: t("interview"),
      cell: (row) => (
        <div className="flex min-w-0 max-w-64 flex-col items-start gap-1">
          <StatusBadge
            tone={row.type === "recruitment" ? "outline" : "neutral"}
          >
            {types(row.type)}
          </StatusBadge>
          {row.job_posting ? (
            <button
              type="button"
              title={t("showPosting", { title: row.job_posting.title })}
              aria-label={t("showPosting", { title: row.job_posting.title })}
              onClick={() => onFilterJobPosting(row)}
              className="max-w-full truncate rounded-sm text-left text-xs font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {row.job_posting.title}
            </button>
          ) : (
            <span className="text-xs text-muted-foreground">
              {t("noPosting")}
            </span>
          )}
        </div>
      ),
    },
    {
      id: "score",
      header: t("score"),
      cell: (row) =>
        row.score === null ? (
          <span className="text-muted-foreground">{values("notScored")}</span>
        ) : (
          <span className="font-medium tabular-nums">{row.score}</span>
        ),
    },
    {
      id: "report",
      header: t("report"),
      cell: (row) => (
        <StatusBadge tone={row.has_report ? "positive" : "neutral"}>
          {row.has_report ? values("available") : values("notAvailable")}
        </StatusBadge>
      ),
    },
    {
      id: "recording",
      header: t("recording"),
      cell: (row) => (
        <StatusBadge tone={row.has_recording ? "positive" : "neutral"}>
          {row.has_recording ? values("recorded") : values("notRecorded")}
        </StatusBadge>
      ),
    },
  ];
  return (
    <PanelTable
      rows={rows}
      columns={columns}
      getRowId={(row) => row.id}
      label={t("label")}
      rowActionLabel={t("details")}
      rowAction={(row) => (
        <Link
          href={routes.admin.interview(row.id)}
          aria-label={t("viewLabel", { name: ownerName(row) })}
          className="inline-grid size-10 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ArrowUpRight className="size-4" aria-hidden />
        </Link>
      )}
    />
  );
}
