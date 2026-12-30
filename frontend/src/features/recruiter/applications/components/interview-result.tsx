"use client";
import { LoadingMorph } from "@/components/ui/loading-morph";
import { ErrorState } from "@/components/ui/error-state";

import {
  useMutation,
  useQuery,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  LoaderCircle,
  ShieldAlert,
  Clock3,
  ListChecks,
  ClipboardCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  applicationKeys,
  getInterviewReport,
  retryEvaluation,
} from "../api/applications";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import type { ApplicationInterview } from "../schemas/application-detail-schema";
import type { InterviewReport } from "../schemas/interview-evidence-schema";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  GradedQuestionList,
  ScoringSummary,
} from "@/features/report/components/report-scoring";
import { GradeColoursProvider } from "@/features/report/components/grade-colours-provider";
import { formatScore } from "@/features/report/utils/scoring";

export function InterviewResult({
  interview,
  onRefresh,
  isRefreshing,
  target,
}: {
  /** Where this interview belongs, for grading it again after a failure. */
  target?: { postingId: string; applicationId: string };
  interview: ApplicationInterview;
  onRefresh: () => void;
  isRefreshing: boolean;
}) {
  const t = useTranslations("recruiter.applications");
  const fmt = useFormatters();
  const user = useSessionUser();

  const reportQuery = useQuery({
    queryKey: applicationKeys.report(user.id, interview.id),
    queryFn: ({ signal }) => getInterviewReport(interview.id, signal),
    enabled: interview.status === "completed",
    staleTime: (q) => (q.state.data?.scoring ? Infinity : 0),
    gcTime: 10 * 60_000,
    retry: false,
  });
  const injectionFlagged = reportQuery.data?.injection_flagged === true;

  const count = reportQuery.data?.question_count;
  const minutes = interview.completed_at
    ? Math.max(
        0,
        Math.round(
          (Date.parse(interview.completed_at) -
            Date.parse(interview.started_at)) /
            60000,
        ),
      )
    : null;
  const facts = (
    <div className="min-w-0 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 font-medium tabular-nums">
        {count !== undefined && (
          <span className="inline-flex items-center gap-1.5">
            <ListChecks aria-hidden className="size-4 text-rolecue-brand" />
            {t("interview.questionCount", { count })}
          </span>
        )}
        {minutes !== null && (
          <span className="inline-flex items-center gap-1.5">
            <Clock3 aria-hidden className="size-4 text-rolecue-brand" />
            {t("interview.duration", { minutes })}
          </span>
        )}
      </div>
    </div>
  );
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <ClipboardCheck aria-hidden className="size-5 text-rolecue-brand" />
          <h2>{t("interview.heading")}</h2>
          <span className="ml-auto rounded-full bg-rolecue-brand/10 px-2.5 py-1 text-xs font-medium text-rolecue-brand">
            {t(`interview.status.${interview.status}`)}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {(!reportQuery.data?.scoring || reportQuery.isError) && (
          <div className="flex flex-wrap items-center gap-4">
            <p className="text-xl font-semibold text-rolecue-brand tabular-nums">
              <span className="sr-only">{t("interview.score")}</span>
              {interview.score !== null
                ? t("interview.scoreValue", {
                    score: formatScore(interview.score, fmt.number),
                  })
                : interview.score_outcome === "withheld"
                  ? t("interview.scoreWithheld")
                  : t("interview.notScored")}
            </p>
            {facts}
          </div>
        )}
        {injectionFlagged && (
          <div
            role="alert"
            data-testid="injection-flagged"
            className="flex items-start gap-3 rounded-lg bg-tone-rose-soft p-3 text-sm"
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
          <EvaluationBreakdown query={reportQuery} facts={facts} />
        ) : interview.status === "pending" ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {t("interview.noBreakdownYet")}
            </p>
            <Button
              variant="outline"
              className="h-11 bg-card"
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
        ) : interview.status === "failed" && target ? (
          <RetryEvaluation target={target} onQueued={onRefresh} />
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

function RetryEvaluation({
  target,
  onQueued,
}: {
  target: { postingId: string; applicationId: string };
  onQueued: () => void;
}) {
  const t = useTranslations("recruiter.applications.interview");
  const errorMessage = useApiErrorMessage();
  const retry = useMutation({
    mutationFn: () => retryEvaluation(target.postingId, target.applicationId),
    onSuccess: onQueued,
  });
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{t("noBreakdownFailed")}</p>
      <Button
        className="h-11"
        disabled={retry.isPending || retry.isSuccess}
        aria-busy={retry.isPending}
        onClick={() => retry.mutate()}
      >
        {retry.isPending && (
          <LoaderCircle
            className="size-4 animate-spin motion-reduce:animate-none"
            aria-hidden
          />
        )}
        {t("retryEvaluation")}
      </Button>
      {retry.isSuccess && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("retryQueued")}
        </p>
      )}
      {retry.isError && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(retry.error, t("retryFailed"))}
        </p>
      )}
    </div>
  );
}

function EvaluationBreakdown({
  query,
  facts,
}: {
  facts: React.ReactNode;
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
    <div className="space-y-6 text-sm">
      {report.scoring && (
        <ScoringSummary report={report} interviewFacts={facts} />
      )}
      {report.summary && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-muted-foreground">
            {t("aiGenerated")}
          </p>
          <p className="leading-relaxed [overflow-wrap:anywhere]">
            {report.summary}
          </p>
        </div>
      )}
      {report.scoring ? (
        <GradeColoursProvider>
          <GradedQuestionList
            answerLabel={t("answer")}
            graded={report.graded_questions ?? []}
            questions={report.questions}
            unanswered={report.unanswered_question}
          />
        </GradeColoursProvider>
      ) : (
        <div className="space-y-2">
          <p className="text-muted-foreground">{t("noBreakdownYet")}</p>
          <Button
            variant="outline"
            className="h-11 bg-card"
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
