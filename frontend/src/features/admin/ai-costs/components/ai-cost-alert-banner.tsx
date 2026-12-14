"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BellRing } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { routes } from "@/config/routes";
import { aiCosts } from "../api/ai-costs";
import { monthStart } from "../lib/dates";
import { formatUsd } from "../lib/money";

export function AiCostAlertBanner() {
  const alerts = useQuery(aiCosts.alerts());
  const month = monthStart(new Date());
  const alert = alerts.data?.find(
    (record) => record.month.startsWith(month) && !record.withdrawn_at,
  );
  if (!alert) return null;

  return (
    <Alert className="min-w-0 border-rolecue-brand/25 xl:col-span-12">
      <BellRing className="text-rolecue-brand" aria-hidden />
      <AlertTitle className="whitespace-normal">
        AI spend reached {formatUsd(alert.total_usd)} of the{" "}
        {formatUsd(alert.threshold_usd)} threshold
      </AlertTitle>
      <AlertDescription>
        {alert.incomplete && (
          <p>The recorded total may still rise as more usage is priced.</p>
        )}
        <Link
          href={routes.admin.aiCosts}
          className="group inline-flex min-h-11 w-fit items-center gap-2 rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          View AI Costs
          <ArrowRight
            className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none motion-reduce:transition-none"
            aria-hidden
          />
        </Link>
      </AlertDescription>
    </Alert>
  );
}
