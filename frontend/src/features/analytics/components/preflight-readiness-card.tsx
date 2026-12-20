"use client";

import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { getJobPostingPreFlight } from "../api/analytics";

interface PreFlightReadinessCardProps {
  jobPostingId: string;
}

export function PreFlightReadinessCard({
  jobPostingId,
}: PreFlightReadinessCardProps) {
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
            <ShieldCheck className="size-4 text-primary" aria-hidden />
            <h2 className="text-base font-semibold tracking-tight">
              Pre-Flight Moderation Readiness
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
              {data.ready_to_submit ? "Ready to submit" : "Needs attention"}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Deterministic check for grading completeness, Admin comments, and JD
            requirement inflation ({data.seniority_level}:{" "}
            {data.required_skill_count} / ≤{data.recommended_max_required}{" "}
            required skills).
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
              <p className="font-medium text-foreground">{c.title}</p>
              <p className="text-muted-foreground">{c.detail}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
