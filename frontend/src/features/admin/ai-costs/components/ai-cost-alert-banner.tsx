"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BellRing } from "lucide-react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { InfoTip } from "@/components/ui/info-tip";
import { routes } from "@/config/routes";
import { aiCosts } from "../api/ai-costs";
import { monthStart } from "../lib/dates";
import { formatUsd } from "../lib/money";

export function AiCostAlertBanner() {
  const t = useTranslations("admin.aiCosts.alertBanner");
  const alerts = useQuery(aiCosts.alerts());
  const month = monthStart(new Date());
  const alert = alerts.data?.find(
    (record) => record.month.startsWith(month) && !record.withdrawn_at,
  );
  if (!alert) return null;

  return (
    <Alert
      variant="destructive"
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-destructive/30 bg-destructive/10 px-4 py-3 xl:col-span-12"
    >
      <BellRing className="size-4 shrink-0" aria-hidden />
      <AlertTitle className="min-w-0 flex-1 text-sm font-medium whitespace-normal">
        {t("title", {
          total: formatUsd(alert.total_usd),
          threshold: formatUsd(alert.threshold_usd),
        })}
      </AlertTitle>
      {alert.incomplete && (
        <InfoTip label={t("incompleteTipLabel")}>
          {t("incompleteTipBody")}
        </InfoTip>
      )}
      <Link
        href={routes.admin.aiCosts}
        className="group inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-destructive/30 px-3 text-sm font-medium text-foreground outline-none hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t("viewAction")}
        <ArrowRight
          className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none motion-reduce:transition-none"
          aria-hidden
        />
      </Link>
    </Alert>
  );
}
