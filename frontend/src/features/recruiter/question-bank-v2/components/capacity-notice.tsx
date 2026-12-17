"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArchiveX, CalendarClock, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { getCapacityStatus, qbankKeys } from "../api/qbank2";

export function useCapacityStatus() {
  const user = useSessionUser();
  return useQuery({
    queryKey: qbankKeys.capacity(user.id),
    queryFn: ({ signal }) => getCapacityStatus(signal),
    staleTime: 30_000,
    retry: false,
  });
}

/**
 * What expiring capacity will do: the questions about to be archived, the ones already archived and waiting
 * to be deleted, and until when the current purchases run. Renders nothing when there is nothing to say.
 */
export function CapacityNotice({
  action,
  alertsOnly = false,
}: {
  /** The renew control beside the warning; without it the notice links to the Question Bank. */
  action?: React.ReactNode;
  /** Only warnings, for screens away from the bank. */
  alertsOnly?: boolean;
}) {
  const t = useTranslations("qbank.capacity.status");
  const fmt = useFormatters();
  const { data } = useCapacityStatus();
  if (!data) return null;
  const { warning, archived, purges_at: purgesAt, blocks } = data;
  const day = (iso: string) => fmt.date(iso, "calendarDay");
  const fallback = (
    <Button asChild size="sm" className="h-9 cursor-pointer">
      <Link href={routes.recruiter.questionBank}>{t("open")}</Link>
    </Button>
  );
  if (!warning && archived === 0 && (alertsOnly || blocks.length === 0))
    return null;
  return (
    <div className="space-y-2">
      {warning && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/50 bg-destructive/10 p-3 text-sm"
        >
          <TriangleAlert
            className="size-5 shrink-0 text-destructive"
            aria-hidden
          />
          <p className="min-w-0 flex-1">
            <strong className="block font-semibold">
              {t("warningTitle", { date: day(warning.archives_at) })}
            </strong>
            {t("warningBody", {
              expired: day(warning.expired_at),
              count: warning.questions,
              days: data.purge_days,
            })}
          </p>
          {action ?? fallback}
        </div>
      )}
      {archived > 0 && purgesAt && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm"
        >
          <ArchiveX
            className="size-5 shrink-0 text-amber-600 dark:text-amber-400"
            aria-hidden
          />
          <p className="min-w-0 flex-1">
            {t("archived", { count: archived, date: day(purgesAt) })}
          </p>
          {!warning && (action ?? fallback)}
        </div>
      )}
      {!alertsOnly && blocks.length > 0 && (
        <ul
          aria-label={t("plansLabel")}
          className="flex flex-wrap gap-1.5 text-xs"
        >
          {blocks.map((block) => (
            <li
              key={`${block.starts_at}-${block.expires_at}-${block.questions}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-brand-primary/40 bg-brand-primary/10 px-2.5 py-1 font-medium text-brand-primary-ink tabular-nums"
            >
              <CalendarClock className="size-3.5" aria-hidden />
              {t("plan", {
                n: block.questions,
                from: day(block.starts_at),
                to: day(block.expires_at),
              })}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
