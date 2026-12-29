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

  const hasAdminComments = data.checks.some(
    (c) => c.code === "admin_comments_present" && c.status !== "pass",
  );
  const ready = data.ready_to_submit && !hasAdminComments;

  return (
    <section className="space-y-4 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden />
            <h2 className="text-xl leading-tight font-bold">{t("title")}</h2>
            <Badge
              variant="outline"
              className={
                ready
                  ? "border-tone-mint/25 bg-tone-mint-soft text-tone-mint"
                  : "border-tone-sun/25 bg-tone-sun-soft text-tone-sun"
              }
            >
              {data.readiness_score}/100 ·{" "}
              {ready ? t("ready") : t("needsAttention")}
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
            className="flex items-start gap-2.5 rounded-xl bg-muted px-3.5 py-2.5 text-xs"
          >
            {c.status === "pass" ? (
              <CheckCircle2
                className="mt-0.5 size-4 shrink-0 text-tone-mint"
                aria-hidden
              />
            ) : c.status === "fail" ? (
              <XCircle
                className="mt-0.5 size-4 shrink-0 text-tone-rose"
                aria-hidden
              />
            ) : (
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0 text-tone-sun"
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
