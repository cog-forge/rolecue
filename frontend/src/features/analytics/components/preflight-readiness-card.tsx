"use client";

import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useSeniorityLevel } from "@/lib/i18n/seniority-level";
import { getJobPostingPreFlight } from "../api/analytics";
import { useCodedText } from "../hooks/use-coded-text";

interface PreFlightReadinessCardProps {
  jobPostingId: string;
}

export function PreFlightReadinessCard({
  jobPostingId,
}: PreFlightReadinessCardProps) {
  const t = useTranslations("recruiter.insights.preflight");
  const seniorityLevel = useSeniorityLevel();
  const text = useCodedText("preflight.checks");
  const { data, isLoading, isError } = useQuery({
    queryKey: ["analytics", "preflight", jobPostingId],
    queryFn: () => getJobPostingPreFlight(jobPostingId),
  });

  if (
    isLoading ||
    isError ||
    !data ||
    typeof data.readiness_score !== "number" ||
    !Array.isArray(data.checks)
  ) {
    return null;
  }

  return (
    <section className="space-y-4 rounded-2xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden />
            <h2 className="text-lg font-semibold tracking-tight">
              {t("title")}
            </h2>
            <Badge
              variant="outline"
              className={
                data.ready_to_submit
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              }
            >
              {data.readiness_score}/100 ·{" "}
              {data.ready_to_submit ? t("ready") : t("needsAttention")}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("description", {
              level: seniorityLevel(data.seniority_level),
              count: data.required_skill_count,
              max: data.recommended_max_required,
            })}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {data.checks.map((c) => (
          <div
            key={c.code}
            className="flex items-start gap-2.5 rounded-xl border bg-background px-3.5 py-2.5 text-xs"
          >
            {c.status === "pass" ? (
              <CheckCircle2
                className="mt-0.5 size-4 shrink-0 text-emerald-500"
                aria-hidden
              />
            ) : c.status === "fail" ? (
              <XCircle
                className="mt-0.5 size-4 shrink-0 text-rose-500"
                aria-hidden
              />
            ) : (
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0 text-amber-500"
                aria-hidden
              />
            )}
            <div className="space-y-0.5">
              <p className="font-medium text-foreground">{text(c).title}</p>
              <p className="text-muted-foreground">{text(c).detail}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
