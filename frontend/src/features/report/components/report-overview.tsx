"use client";
import { NextPractice } from "@/features/roadmap/components/next-practice";
import { SessionRoadmapResult } from "@/features/roadmap/components/session-roadmap-result";
import { ErrorState } from "@/components/ui/error-state";

import { useEffect } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { MotionFade } from "@/components/motion";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  getInterviewReport,
  reportKeys,
  retryInterviewEvaluation,
} from "../api/report";
import type { Report } from "../schemas/report-schema";
import { apiStatus, isAccessDenied } from "../utils/api-status";
import { getGradeBands, gradeBandKeys } from "../api/grade-bands";
import { DEFAULT_GRADE_BANDS } from "../utils/grade-bands";
import { GradeColoursContext } from "./grade-bands-context";
import { ReportBody } from "./report-body";

/** While evaluation is pending, refetch every few seconds for about three minutes, then leave it to
 * "Check again". Both successful and failed fetches count, so the bound holds across remounts and
 * against an API that keeps erroring.
 */
export const REPORT_POLL_MS = 4000;
export const REPORT_MAX_POLLS = 45;
function autoRefreshes(
  status: string | undefined,
  state: { dataUpdateCount: number; errorUpdateCount: number } | undefined,
) {
  const fetches =
    (state?.dataUpdateCount ?? 0) + (state?.errorUpdateCount ?? 0);
  return status === "pending" && fetches < REPORT_MAX_POLLS;
}

// One interview report for the user who may read it. The Go API decides visibility; a refused or
// missing report looks the same (404), so this screen does not reveal whether it exists.
export function ReportOverview({ reportId }: { reportId: string }) {
  const t = useTranslations("candidate.report");
  const user = useSessionUser();
  const cache = useQueryClient();
  const validId = z.uuid().safeParse(reportId).success;
  // A Recruiter reads results in the colours they chose; everyone else gets the built-in ones.
  const isRecruiter = user.role === "recruiter";
  const chosen = useQuery({
    queryKey: gradeBandKeys.mine(user.id),
    queryFn: ({ signal }) => getGradeBands(signal),
    enabled: isRecruiter,
    retry: false,
  });
  const gradeColours = {
    bands: chosen.data?.bands ?? DEFAULT_GRADE_BANDS,
    editHref: isRecruiter
      ? `${routes.recruiter.questionBankSettings}?tab=grades`
      : null,
  };
  const queryKey = reportKeys.detail(user.id, reportId);
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => getInterviewReport(reportId, signal),
    enabled: validId,
    // Evaluation finishes on the server, so every visit asks again.
    refetchOnMount: "always",
    refetchInterval: (current) =>
      autoRefreshes(current.state.data?.status, current.state)
        ? REPORT_POLL_MS
        : false,
    retry: false,
  });
  // Reading the update times re-renders after every fetch, even when the report is unchanged.
  const pollState =
    query.dataUpdatedAt || query.errorUpdatedAt
      ? cache.getQueryState(queryKey)
      : undefined;
  // Whether a recruitment interview could be evaluated is not the Candidate's to see or to retry: for
  // them it is submitted.
  const report: Report | undefined =
    query.data?.type === "recruitment" &&
    query.data.status === "failed" &&
    user.role === "candidate"
      ? { ...query.data, status: "completed" }
      : query.data;
  const denied = isAccessDenied(query.error);
  useEffect(() => {
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);
  const retryEvaluation = useMutation({
    mutationFn: () => retryInterviewEvaluation(reportId),
    onSuccess: () => {
      void query.refetch();
    },
  });
  const retryErrorCode = isAxiosError<{ error?: { code?: string } }>(
    retryEvaluation.error,
  )
    ? retryEvaluation.error.response?.data?.error?.code
    : undefined;
  const retryExhausted = retryErrorCode === "EVALUATION_ATTEMPTS_EXCEEDED";
  const retryErrorMessage = retryEvaluation.isError
    ? retryExhausted
      ? t("retryEvaluationExhausted")
      : retryErrorCode === "RATE_LIMITED" ||
          apiStatus(retryEvaluation.error) === 429
        ? t("retryEvaluationRateLimited")
        : t("retryEvaluationError")
    : null;

  return (
    <section className="w-full space-y-5 pb-6">
      <Link
        href={routes.history}
        className="group inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft
          className="size-4 motion-safe:transition-transform motion-safe:group-hover:-translate-x-0.5"
          aria-hidden="true"
        />
        {t("backToHistory")}
      </Link>

      {!validId ? (
        <ErrorState
          headingLevel={1}
          title={t("invalidTitle")}
          description={t("invalidText")}
        >
          <Button
            asChild
            variant="outline"
            className="mt-4 h-auto min-h-11 py-2 whitespace-normal"
          >
            <Link href={routes.history}>{t("openHistory")}</Link>
          </Button>
        </ErrorState>
      ) : query.isPending ? (
        <div role="status" className="space-y-5">
          <div className="space-y-2.5">
            <Skeleton className="h-4 w-32 rounded-md" />
            <Skeleton className="h-8 w-64 rounded-md" />
            <div className="flex flex-wrap gap-3">
              <Skeleton className="h-5 w-24 rounded-full" />
              <Skeleton className="h-5 w-40 rounded-md" />
            </div>
          </div>
          <div className="space-y-5 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5 sm:p-6">
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-6">
              <Skeleton className="h-36 rounded-xl" />
              <div className="space-y-2.5 py-2">
                <Skeleton className="h-5 w-28 rounded-md" />
                <Skeleton className="h-4 w-full rounded-md" />
                <Skeleton className="h-4 w-5/6 rounded-md" />
                <Skeleton className="h-4 w-2/3 rounded-md" />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Skeleton className="h-20 rounded-xl" />
              <Skeleton className="h-20 rounded-xl" />
            </div>
          </div>
          <div className="space-y-4 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5 sm:p-6">
            <Skeleton className="h-6 w-32 rounded-md" />
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
          <span className="sr-only">{t("loading")}</span>
        </div>
      ) : denied ? (
        <ErrorState
          headingLevel={1}
          title={t("deniedTitle")}
          description={t("accessChecking")}
        ></ErrorState>
      ) : apiStatus(query.error) === 404 ? (
        <ErrorState
          headingLevel={1}
          title={t("notFoundTitle")}
          description={t("notFoundText")}
        >
          <Button
            asChild
            variant="outline"
            className="mt-4 h-auto min-h-11 py-2 whitespace-normal"
          >
            <Link href={routes.history}>{t("openHistory")}</Link>
          </Button>
        </ErrorState>
      ) : query.isError || !report ? (
        <ErrorState
          headingLevel={1}
          title={t("errorTitle")}
          description={t("errorText")}
          onRetry={() => void query.refetch()}
          retryLabel={t("retry")}
          isRetrying={query.isFetching}
        ></ErrorState>
      ) : (
        <MotionFade key={report.status} className="space-y-5">
          <GradeColoursContext.Provider value={gradeColours}>
            <ReportBody
              report={report}
              autoRefresh={autoRefreshes(report.status, pollState)}
              checking={query.isFetching}
              onCheckAgain={() => void query.refetch()}
              onRetryEvaluation={
                retryExhausted ? undefined : () => retryEvaluation.mutate()
              }
              retryingEvaluation={retryEvaluation.isPending}
              retryEvaluationError={retryErrorMessage}
              next={
                report.type === "practice" && !report.injection_flagged ? (
                  <NextPractice sessionId={reportId} />
                ) : undefined
              }
            />
          </GradeColoursContext.Provider>
          {report.type === "practice" &&
            report.status === "completed" &&
            !report.injection_flagged && (
              <SessionRoadmapResult sessionId={reportId} />
            )}
        </MotionFade>
      )}
    </section>
  );
}
