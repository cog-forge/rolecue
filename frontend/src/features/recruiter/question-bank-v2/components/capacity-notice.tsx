"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { TriangleAlert } from "lucide-react";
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
 * What expiring capacity will do: the questions about to be deleted. Renders nothing when there is nothing
 * to say.
 */
export function CapacityNotice({
  action,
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
  const { warning } = data;
  const day = (iso: string) => fmt.date(iso, "calendarDay");
  const fallback = (
    <Button asChild size="sm" className="h-9 cursor-pointer">
      <Link href={routes.recruiter.questionBank}>{t("open")}</Link>
    </Button>
  );
  if (!warning) return null;
  return (
    <div className="space-y-2">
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
            {t("warningTitle", { date: day(warning.deletes_at) })}
          </strong>
          {t("warningBody", {
            expired: day(warning.expired_at),
            count: warning.questions,
          })}
        </p>
        {action ?? fallback}
      </div>
    </div>
  );
}
