"use client";
import { LoadingMorph } from "@/components/ui/loading-morph";
import { ErrorState } from "@/components/ui/error-state";

import { useState } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { LoaderCircle, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { applicationKeys, getInterviewReport } from "../api/applications";
import type { ApplicationInterview } from "../schemas/application-detail-schema";
import type { InterviewReport } from "../schemas/interview-evidence-schema";
import { formatDeadline } from "../utils/application-dates";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  GradedQuestionList,
  ScoringSummary,
} from "@/features/report/components/report-scoring";
import { formatScore } from "@/features/report/utils/scoring";

// The Candidate's interview result. The score and status come with the detail. For completed
// evaluations the report (a cached database read with no AI cost) is loaded so any prompt-injection
// alert is visible without expanding the breakdown, while the detailed rubric stays collapsed until
// the Recruiter asks for it.
export function InterviewResult({
  interview,
  onRefresh,
  isRefreshing,
}: {
  interview: ApplicationInterview;
  onRefresh: () => void;
  isRefreshing: boolean;
}) {
  const t = useTranslations("recruiter.applications");
  const fmt = useFormatters();
  const user = useSessionUser();
  const [open, setOpen] = useState(false);
  const reportQuery = useQuery({
    queryKey: applicationKeys.report(user.id, interview.id),
    queryFn: ({ signal }) => getInterviewReport(interview.id, signal),
    enabled: interview.status === "completed",
    staleTime: (q) => (q.state.data?.scoring ? Infinity : 0),
    gcTime: 10 * 60_000,
    retry: false,
  });
  const injectionFlagged = reportQuery.data?.injection_flagged === true;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("interview.heading")}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t("facts.status")}</dt>
            <dd className="mt-1 font-medium">
              {t(`interview.status.${interview.status}`)}
            </dd>
          </div>
          <div className="row-span-2 rounded-xl border border-rolecue-brand/15 bg-rolecue-brand/5 p-3 sm:col-start-2 sm:row-start-1">
            <dt className="text-muted-foreground">{t("interview.score")}</dt>
            <dd className="mt-1 text-xl font-semibold text-rolecue-brand tabular-nums">
              {interview.score !== null
                ? t("interview.scoreValue", {
                    score: formatScore(interview.score, fmt.number),
                  })
                : interview.score_outcome === "withheld"
                  ? t("interview.scoreWithheld")
                  : t("interview.notScored")}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("interview.started")}</dt>
            <dd className="font-medium tabular-nums">
              <time
                dateTime={interview.started_at}
                title={interview.started_at}
              >
                {formatDeadline(interview.started_at, fmt)}
              </time>
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">
              {t("interview.completed")}
            </dt>
            <dd className="font-medium tabular-nums">
              {interview.completed_at ? (
                <time
                  dateTime={interview.completed_at}
                  title={interview.completed_at}
                >
                  {formatDeadline(interview.completed_at, fmt)}
                </time>
              ) : (
                t("interview.notCompleted")
              )}
            </dd>
          </div>
          {interview.end_reason ? (
            <div>
              <dt className="text-muted-foreground">{t("interview.ended")}</dt>
              <dd className="mt-1 font-medium">
                {t(`interview.endReason.${interview.end_reason}`)}
              </dd>
            </div>
          ) : null}
        </dl>

        {injectionFlagged && (
          <div
            role="alert"
            data-testid="injection-flagged"
            className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm"
          >
            <ShieldAlert
              className="mt-0.5 size-4 shrink-0 text-destructive"
              aria-hidden
            />
            <div className="min-w-0">
              <p className="font-medium text-destructive">
                {t("interview.flaggedTitle")}
              </p>
              <p className="mt-1 text-muted-foreground">
                {t("interview.flaggedText")}
              </p>
            </div>
          </div>
        )}

        {interview.status === "completed" ? (
          <div className="space-y-3 border-t pt-6">
            <Button
              variant="outline"
              className="h-11 bg-background"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              {open
                ? t("interview.hideEvaluation")
                : t("interview.showEvaluation")}
            </Button>
            {open && <EvaluationBreakdown query={reportQuery} />}
          </div>
        ) : interview.status === "pending" ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {t("interview.noBreakdownYet")}
            </p>
            <Button
              variant="outline"
              className="h-11 bg-background"
              disabled={isRefreshing}
              aria-busy={isRefreshing}
              onClick={onRefresh}
            >
              {isRefreshing && (
                <LoaderCircle
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
              )}
              {t("interview.checkAgain")}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t(
              interview.status === "failed"
                ? "interview.noBreakdownFailed"
                : "interview.notFinished",
            )}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

// The detailed evaluation breakdown, revealed when the Recruiter expands the panel.
function EvaluationBreakdown({
  query,
}: {
  query: UseQueryResult<InterviewReport>;
}) {
  const t = useTranslations("recruiter.applications.interview");
  const tCommon = useTranslations("common");

  if (query.isPending)
    return <LoadingMorph variant="compact" label={t("evaluationLoading")} />;
  if (query.isError)
    return (
      <ErrorState
        variant="compact"
        description={t("evaluationFailed")}
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
        retryLabel={tCommon("actions.tryAgain")}
      />
    );

  const report = query.data;
  return (
    <div className="space-y-4 rounded-xl border p-4 text-sm">
      {report.summary && (
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
            {t("aiGenerated")}
          </p>
          <p className="leading-relaxed [overflow-wrap:anywhere]">
            {report.summary}
          </p>
        </div>
      )}
      {report.scoring ? (
        <>
          <ScoringSummary report={report} />
          <GradedQuestionList
            graded={report.graded_questions ?? []}
            questions={report.questions}
            unanswered={report.unanswered_question}
          />
        </>
      ) : (
        <div className="space-y-2">
          <p className="text-muted-foreground">{t("noBreakdownYet")}</p>
          <Button
            variant="outline"
            className="h-11 bg-background"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {t("checkAgain")}
          </Button>
        </div>
      )}
    </div>
  );
}
