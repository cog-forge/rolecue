import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  CircleOff,
  GraduationCap,
} from "lucide-react";
import type { DataTableColumn } from "@/components/data-table/data-table";
import { PanelTable } from "@/components/data-table/data-panel";
import { PersonCell } from "@/components/data-table/panel-controls";
import { Badge } from "@/components/ui/badge";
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
      // Tighter cells, so the Details column stays on screen at 1440px.
      className: "px-3 py-4",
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
      // Tighter cells, so the Details column stays on screen at 1440px.
      className: "px-3 py-4",
      header: t("interview"),
      cell: (row) => {
        const TypeIcon = row.type === "recruitment" ? Briefcase : GraduationCap;
        return (
          <div className="flex min-w-0 max-w-52 flex-col items-start gap-1">
            <Badge
              variant={row.type === "recruitment" ? "outline" : "secondary"}
              className="h-6 gap-1.5 px-2.5"
            >
              <TypeIcon className="size-3.5 shrink-0" aria-hidden />
              {types(row.type)}
            </Badge>
            {row.job_posting ? (
              <button
                type="button"
                title={t("showPosting", { title: row.job_posting.title })}
                aria-label={t("showPosting", { title: row.job_posting.title })}
                onClick={() => onFilterJobPosting(row)}
                className="max-w-full cursor-pointer truncate rounded-sm text-left text-xs font-medium underline-offset-4 transition-colors hover:text-brand-primary-ink hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {row.job_posting.title}
              </button>
            ) : (
              <span className="text-xs text-muted-foreground">
                {t("noPosting")}
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: "score",
      // Tighter cells, so the Details column stays on screen at 1440px.
      className: "px-3 py-4",
      header: t("score"),
      cell: (row) =>
        row.score === null ? (
          row.type === "recruitment" ? (
            <span
              className="text-muted-foreground"
              title={values("privateScoreTooltip")}
            >
              {values("privateScore")}
            </span>
          ) : (
            <span className="text-muted-foreground">{values("notScored")}</span>
          )
        ) : (
          <span className="font-medium tabular-nums">{row.score}</span>
        ),
    },
    {
      id: "report",
      // Tighter cells, so the Details column stays on screen at 1440px.
      className: "px-3 py-4",
      header: t("report"),
      cell: (row) => {
        const Icon = row.has_report ? CheckCircle2 : CircleOff;
        return (
          <Badge
            variant={row.has_report ? "positive" : "secondary"}
            className="h-6 gap-1.5 px-2.5"
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            {row.has_report ? values("available") : values("notAvailable")}
          </Badge>
        );
      },
    },
    {
      id: "recording",
      // Tighter cells, so the Details column stays on screen at 1440px.
      className: "px-3 py-4",
      header: t("recording"),
      cell: (row) => {
        const Icon = row.has_recording ? CheckCircle2 : CircleOff;
        return (
          <Badge
            variant={row.has_recording ? "positive" : "secondary"}
            className="h-6 gap-1.5 px-2.5"
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            {row.has_recording ? values("recorded") : values("notRecorded")}
          </Badge>
        );
      },
    },
  ];
  return (
    <PanelTable
      rows={rows}
      columns={columns}
      getRowId={(row) => row.id}
      label={t("label")}
      rowActionLabel={t("details")}
      rowActionClassName="w-24 px-3"
      rowAction={(row) => (
        <Link
          data-row-link
          href={routes.admin.interview(row.id)}
          aria-label={t("viewLabel", { name: ownerName(row) })}
          title={t("viewLabel", { name: ownerName(row) })}
          className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-md bg-brand-primary/10 px-2.5 text-xs font-medium text-brand-primary-ink transition-colors hover:bg-brand-primary/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {t("details")}
          <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
        </Link>
      )}
    />
  );
}
