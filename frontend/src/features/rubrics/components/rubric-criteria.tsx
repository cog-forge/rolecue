"use client";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Accordion as AccordionPrimitive } from "radix-ui";
import { ChevronDown } from "lucide-react";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { evaluationKeys } from "@/features/recruiter/evaluation/api/evaluation";
import { getRubric, getRubricMetrics, rubricKeys } from "../api/rubrics";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";

// Shared read-only criteria presentation for bank review, Admin views and reports.
export function RubricCriteria({ rubricId }: { rubricId: string }) {
  const [open, setOpen] = useState(false);
  const t = useTranslations("common.rubricReview");
  const user = useSessionUser();
  const errorMessage = useApiErrorMessage();
  const rubric = useQuery({
    queryKey: rubricKeys.detail(user.id, rubricId),
    queryFn: ({ signal }) => getRubric(rubricId, signal),
    enabled: open,
    retry: false,
  });
  const metrics = useQuery({
    queryKey: evaluationKeys.metrics(user.id),
    queryFn: ({ signal }) => getRubricMetrics(signal),
    enabled: open,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const error = rubric.error ?? metrics.error;
  return (
    <Accordion
      type="single"
      collapsible
      value={open ? "criteria" : ""}
      onValueChange={(value) => setOpen(value === "criteria")}
    >
      <AccordionItem
        value="criteria"
        className="t-acc border-none"
        data-open={String(open)}
      >
        <AccordionTrigger
          showIndicator={false}
          className="t-acc-head min-h-11 items-center justify-start gap-2 text-xs font-medium text-rolecue-brand"
        >
          {t("viewCriteria")}
          <ChevronDown className="t-acc-chevron size-4" aria-hidden />
        </AccordionTrigger>
        <AccordionPrimitive.Content
          forceMount
          className="t-acc-panel"
          inert={!open}
          aria-hidden={!open}
        >
          <div className="t-acc-panel-inner">
            <div className="space-y-3 pb-4">
              {(rubric.isPending || metrics.isPending) && (
                <div
                  role="status"
                  aria-label={t("loading")}
                  className="space-y-2.5"
                >
                  <Skeleton className="h-20 rounded-lg" />
                  <Skeleton className="h-20 rounded-lg" />
                  <span className="sr-only">{t("loading")}</span>
                </div>
              )}
              {error && (
                <ErrorState
                  variant="compact"
                  description={errorMessage(error, t("failed"))}
                  onRetry={() => {
                    void rubric.refetch();
                    void metrics.refetch();
                  }}
                  retryLabel={t("retry")}
                />
              )}
              {!error &&
                rubric.data?.criteria?.map((criterion, index) => {
                  const metricName =
                    metrics.data?.find(
                      (metric) => metric.id === criterion.metric_id,
                    )?.name ?? t("metricUnavailable");
                  const showMetricTag =
                    metricName.trim().toLowerCase() !==
                    criterion.name.trim().toLowerCase();
                  return (
                    <div
                      key={criterion.id ?? index}
                      className="space-y-2 rounded-lg border border-border/80 bg-card/80 p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-foreground wrap-anywhere">
                            {criterion.name}
                          </p>
                          {showMetricTag && (
                            <span className="inline-flex items-center rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                              {metricName}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 rounded-full border border-brand-primary/25 bg-brand-primary/10 px-2.5 py-0.5 text-xs font-semibold text-brand-primary-ink tabular-nums">
                          {t("points", { count: criterion.max_points })}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed whitespace-pre-line text-muted-foreground wrap-anywhere">
                        {criterion.scoring_guide}
                      </p>
                    </div>
                  );
                })}
            </div>
          </div>
        </AccordionPrimitive.Content>
      </AccordionItem>
    </Accordion>
  );
}
