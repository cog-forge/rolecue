"use client";

import { useState } from "react";
import { ChevronDown, Scale } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { EvaluationCriteria } from "@/features/recruiter/evaluation/components/evaluation-criteria";
import { MetricCoverage } from "@/components/feedback/metric-coverage";
import { coverageBlocks, type Coverage } from "@/lib/api/coverage-schema";
import { cn } from "@/lib/utils";

// The evaluation weights sit with the questions they score. Closed until asked for, so the bank stays
// the first thing on the screen.
export function WeightsSection({
  postingId,
  coverage,
}: {
  postingId: string;
  coverage: Coverage | null | undefined;
}) {
  const t = useTranslations("recruiter.evaluation");
  const [open, setOpen] = useState(
    () =>
      typeof window !== "undefined" && window.location.hash === "#evaluation",
  );
  return (
    <div id="evaluation" className="space-y-4">
      {/* One status bar under the step bar is enough: a covered bank says so on the button, and the
          detail shows when it blocks the submission or the section is open. */}
      {(open || coverageBlocks(coverage)) && (
        <MetricCoverage coverage={coverage} audience="recruiter" />
      )}
      <Button
        type="button"
        variant="outline"
        className="min-h-11 text-brand-primary-ink"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Scale aria-hidden />
        {t("title")}
        {coverage?.assessed && (
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-bold tabular-nums",
              coverage.passes
                ? "bg-tone-mint-soft text-tone-mint"
                : "bg-tone-sun-soft text-tone-sun",
            )}
          >
            {coverage.covered}/{coverage.total}
          </span>
        )}
        <ChevronDown
          aria-hidden
          className={cn("size-4 transition-transform", open && "rotate-180")}
        />
      </Button>
      {open && <EvaluationCriteria postingId={postingId} embedded />}
    </div>
  );
}
