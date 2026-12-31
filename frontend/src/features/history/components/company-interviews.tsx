"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Briefcase, ClipboardList, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { openRow } from "@/components/data-table/data-panel";
import { routes } from "@/config/routes";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { subjectTone } from "@/lib/tone";
import type { HistoryItem } from "../schemas/history-schema";
import { HistoryResult } from "./history-result";

/** The Candidate's interviews for a job, newest first. They have no score to show, and how they ended is in their details. */
export function CompanyInterviews({ items }: { items: HistoryItem[] }) {
  const t = useTranslations("candidate.history");
  return (
    <ul
      aria-label={t("companyList")}
      className="divide-y overflow-hidden rounded-2xl bg-card text-sm shadow-card ring-1 ring-border/70"
    >
      {items.map((item) => (
        <CompanyRow key={item.id} item={item} />
      ))}
    </ul>
  );
}

function CompanyRow({ item }: { item: HistoryItem }) {
  const t = useTranslations("candidate.history");
  const fmt = useFormatters();
  const title = item.job_posting_title ?? "";
  return (
    <li
      onClick={openRow}
      className="grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2.5 p-4 transition-colors duration-(--duration-quick) hover:bg-muted/60 has-[a[data-row-link]:focus-visible]:bg-muted/60 motion-reduce:transition-none md:grid-cols-[auto_minmax(0,1fr)_12rem_11rem] md:px-5"
    >
      <IconTile icon={Briefcase} tone={subjectTone.application} />
      <div className="min-w-0">
        <Link
          data-row-link
          href={routes.reports.detail(item.id)}
          aria-label={t("openReport", { title })}
          className="block rounded-sm text-base font-semibold [overflow-wrap:anywhere] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {title}
        </Link>
        <time
          dateTime={item.started_at}
          className="mt-0.5 block text-muted-foreground tabular-nums"
        >
          {fmt.date(item.started_at, "localDateTime")}
        </time>
      </div>
      <div className="max-md:col-start-2">
        <HistoryResult item={item} />
      </div>
      <div className="flex justify-end max-md:col-start-2 max-md:justify-start max-md:empty:hidden">
        {item.status === "in_progress" ? (
          <Button asChild className="h-10 px-4">
            <Link href={routes.interviews.room(item.id)}>
              <Play aria-hidden />
              {t("continue")}
            </Link>
          </Button>
        ) : item.application_id ? (
          <Button asChild variant="outline" className="h-10 px-4">
            <Link href={routes.application(item.application_id)}>
              <ClipboardList aria-hidden />
              {t("application")}
            </Link>
          </Button>
        ) : null}
      </div>
    </li>
  );
}
