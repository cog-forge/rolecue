import { useInterviewDelta } from "@/features/analytics/hooks/use-interview-delta";
import { AiLoader } from "@/components/ui/ai-loader";
import { RotateButton } from "@/components/ui/rotate-button";
import { ErrorState } from "@/components/ui/error-state";
import { ReportExport } from "./report-export";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock,
  FileText,
  Info,
  LoaderCircle,
  Play,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { routes } from "@/config/routes";
import type { Report, ReportQuestion } from "../schemas/report-schema";
import { groupByQuestion } from "../utils/question-groups";
import { formatInterviewTime } from "../utils/report-text";
import {
  DifficultyBadge,
  QuestionGrading,
  ScoringSummary,
} from "./report-scoring";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { PostSessionDeltaCard } from "@/features/analytics/components/post-session-delta-card";
import { PageHeader } from "@/components/layout/page-header";
import { subjectTone } from "@/lib/tone";

// The tag name in the message becomes a <time> element carrying the machine-readable instant.
function timeTag(iso: string) {
  return {
    time: (chunks: ReactNode) => <time dateTime={iso}>{chunks}</time>,
  };
}

// Renders what the API returned. Metric names and weights come from the server, never from here.
// Null sections (a recruitment report seen by the Candidate) are simply not shown.
export function ReportBody({
  report,
  onCheckAgain,
  checking,
  onRetryEvaluation,
  retryingEvaluation = false,
  retryEvaluationError = null,
  next,
}: {
  report: Report;
  onCheckAgain: () => void;
  checking: boolean;
  onRetryEvaluation?: () => void;
  retryingEvaluation?: boolean;
  retryEvaluationError?: string | null;
  /** What to do after reading the score. */
  next?: ReactNode;
}) {
  const t = useTranslations("candidate.report");
  const fmt = useFormatters();
  const { type, status } = report;
  const finished = status === "completed";
  const { data: delta } = useInterviewDelta(
    report.interview_id,
    finished && type === "practice" && !report.injection_flagged,
  );

  const endedEarly =
    report.end_reason !== null && report.end_reason !== "completed";

  return (
    <div className="space-y-5 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-(--duration-fast)">
      <PageHeader
        icon={FileText}
        tone={subjectTone.score}
        title={t(`type.${type}`)}
        meta={
          <>
            <ReportStatusBadge status={status} endReason={report.end_reason} />
            <span className="tabular-nums">
              {t.rich("startedAt", {
                when: formatInterviewTime(report.started_at, fmt),
                ...timeTag(report.started_at),
              })}
            </span>
            {report.completed_at && (
              <span className="tabular-nums">
                {t.rich(endedEarly ? "endedAt" : "completedAt", {
                  when: formatInterviewTime(report.completed_at, fmt),
                  ...timeTag(report.completed_at),
                })}
              </span>
            )}
          </>
        }
        actions={<ReportExport report={report} />}
      />

      {finished && type === "practice" && report.injection_flagged && (
        <Alert className="rounded-xl bg-tone-rose-soft text-foreground [&>svg]:text-destructive">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("flagged.title")}</AlertTitle>
          <AlertDescription>{t("flagged.description")}</AlertDescription>
        </Alert>
      )}
      {/* A question counted as zero explains itself, but not why the interviewer stopped. */}
      {(report.end_reason === "stopped_early" ||
        !(report.graded_questions ?? []).some((q) => q.counted_as_zero)) && (
        <EndNotice report={report} />
      )}

      <StatusNotice
        interviewId={report.interview_id}
        status={status}
        onCheckAgain={onCheckAgain}
        checking={checking}
        onRetryEvaluation={onRetryEvaluation}
        retryingEvaluation={retryingEvaluation}
        retryEvaluationError={retryEvaluationError}
      />

      {finished && (report.scoring || report.summary) ? (
        <Card className="rounded-3xl py-0">
          <CardContent className="p-4 sm:p-6">
            {report.scoring ? (
              <ScoringSummary
                report={report}
                presentation="candidate"
                delta={delta}
                next={next}
                countKey={report.interview_id}
              />
            ) : report.summary ? (
              <div className="space-y-2">
                <h2 className="text-xl leading-tight font-bold">
                  {t("summary")}
                </h2>
                <p className="max-w-prose text-sm leading-relaxed wrap-anywhere whitespace-pre-line text-muted-foreground">
                  {report.summary}
                </p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {finished && type === "practice" && !report.injection_flagged && (
        <PostSessionDeltaCard interviewId={report.interview_id} />
      )}

      {finished && (report.questions?.length || report.unanswered_question) ? (
        <Card className="gap-0 rounded-3xl py-0">
          <CardHeader className="border-b px-4 py-4 sm:px-6">
            <h2 className="text-xl leading-tight font-bold">
              {t("questions")}
            </h2>
          </CardHeader>
          <CardContent className="px-0">
            <ol role="list" className="divide-y">
              {groupByQuestion(report.questions ?? []).map(
                ({ core, followUps }) => (
                  <li
                    key={core.position}
                    className="space-y-3 px-4 py-4 sm:px-6 sm:py-5"
                  >
                    <h3 className="flex items-start gap-2.5 text-lg leading-snug font-bold wrap-anywhere">
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-secondary font-sans text-sm text-brand-secondary-foreground tabular-nums">
                        {fmt.number(core.question_number)}
                      </span>
                      <span className="min-w-0 self-center">
                        {core.question}
                      </span>
                    </h3>
                    <div className="space-y-3 sm:ms-10.5">
                      <DifficultyBadge
                        level={
                          report.graded_questions?.find(
                            (entry) =>
                              entry.question_number === core.question_number,
                          )?.difficulty
                        }
                      />
                      <TurnDetails item={core} />
                      {followUps.length > 0 && (
                        <ol className="space-y-2">
                          {followUps.map((item) => (
                            <li key={item.position}>
                              <details
                                className="group rounded-xl bg-muted"
                                data-testid="question-followup"
                              >
                                <summary className="flex min-h-11 cursor-pointer list-none items-start gap-2.5 rounded-xl px-3 py-2.5 text-sm transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                                  <ChevronRight
                                    aria-hidden="true"
                                    className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none"
                                  />
                                  <span className="min-w-0 [overflow-wrap:anywhere]">
                                    <span className="font-medium text-muted-foreground">
                                      {t("followUp")}
                                    </span>
                                    <span
                                      aria-hidden="true"
                                      className="mx-1.5 text-muted-foreground"
                                    >
                                      ·
                                    </span>
                                    <span className="font-medium text-foreground">
                                      {item.question}
                                    </span>
                                  </span>
                                </summary>
                                <div className="border-t px-3 py-3">
                                  <TurnDetails item={item} />
                                </div>
                              </details>
                            </li>
                          ))}
                        </ol>
                      )}
                      <GradingOf
                        graded={report.graded_questions}
                        questionNumber={core.question_number}
                      />
                    </div>
                  </li>
                ),
              )}
              {report.unanswered_question && (
                <UnansweredItem
                  question={report.unanswered_question}
                  countedAsZero={
                    report.end_reason === "left" ||
                    report.end_reason === "stopped_early"
                  }
                />
              )}
            </ol>
          </CardContent>
        </Card>
      ) : null}

      {finished && type === "recruitment" && !report.breakdown ? (
        <div className="space-y-4 rounded-xl bg-muted p-4 text-sm sm:p-5">
          <div className="flex items-start gap-3 text-muted-foreground">
            <ShieldCheck
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <div className="space-y-1.5">
              <p className="max-w-prose leading-relaxed">
                {t("recruitmentNote")}
              </p>
              <p className="max-w-prose leading-relaxed">
                {t("recruitmentNextStep")}
              </p>
            </div>
          </div>
          <div className="sm:ms-7">
            <Button asChild className="min-h-11 gap-2">
              <Link
                href={
                  report.application_id
                    ? routes.application(report.application_id)
                    : routes.applications
                }
              >
                {t("viewApplication")}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ReportStatusBadge({
  status,
  endReason,
}: {
  status: Report["status"];
  endReason: Report["end_reason"];
}) {
  const t = useTranslations("candidate.report");
  if (status === "completed") {
    if (endReason && endReason !== "completed") {
      return (
        <Badge
          aria-live="polite"
          variant="outline"
          className={
            endReason === "left"
              ? "h-6 gap-1.5 border-transparent bg-tone-rose-soft px-2.5 text-tone-rose"
              : "h-6 gap-1.5 border-transparent bg-tone-sun-soft px-2.5 text-tone-sun"
          }
        >
          <Clock className="size-3.5 shrink-0" aria-hidden="true" />
          {t(`status.${endReason}`)}
        </Badge>
      );
    }
    return (
      <Badge
        aria-live="polite"
        variant="positive"
        className="h-6 gap-1.5 px-2.5"
      >
        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
        {t("status.completed")}
      </Badge>
    );
  }
  if (status === "failed") {
    return (
      <Badge
        aria-live="polite"
        variant="destructive"
        className="h-6 gap-1.5 border-destructive/30 px-2.5"
      >
        <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
        {t("status.failed")}
      </Badge>
    );
  }
  if (status === "pending") {
    return (
      <Badge
        aria-live="polite"
        variant="outline"
        className="h-6 gap-1.5 border-transparent bg-brand-secondary px-2.5 text-brand-secondary-foreground"
      >
        <LoaderCircle
          className="size-3.5 shrink-0 motion-safe:animate-spin"
          aria-hidden="true"
        />
        {t("status.pending")}
      </Badge>
    );
  }
  return (
    <Badge
      aria-live="polite"
      variant="secondary"
      className="h-6 gap-1.5 border-border/80 px-2.5 text-secondary-foreground"
    >
      <Clock className="size-3.5 shrink-0" aria-hidden="true" />
      {t("status.in_progress")}
    </Badge>
  );
}

// The question that was open when the session ended: it has no answer, and says why.
function UnansweredItem({
  question,
  countedAsZero,
}: {
  question: NonNullable<Report["unanswered_question"]>;
  countedAsZero: boolean;
}) {
  const t = useTranslations("candidate.report.scoring.unanswered");
  const fmt = useFormatters();
  return (
    <li
      className="space-y-3 px-4 py-4 sm:px-6 sm:py-5"
      data-testid="report-unanswered"
    >
      <h3 className="flex items-start gap-2.5 text-lg leading-snug font-bold wrap-anywhere">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-secondary font-sans text-sm text-brand-secondary-foreground tabular-nums">
          {fmt.number(question.question_number)}
        </span>
        <span className="min-w-0 self-center">{question.question}</span>
      </h3>
      <p className="text-sm text-muted-foreground sm:ms-10.5">
        {t(
          countedAsZero && question.reason === "not_answered"
            ? "counted_zero"
            : question.reason,
        )}
      </p>
    </li>
  );
}

// The rubric grading of one core question, when the evaluation graded it.
function GradingOf({
  graded,
  questionNumber,
}: {
  graded: Report["graded_questions"];
  questionNumber: number;
}) {
  const item = graded?.find(
    (entry) => entry.question_number === questionNumber,
  );
  return item ? <QuestionGrading question={item} /> : null;
}

// The Candidate's answer to one question.
function TurnDetails({ item }: { item: ReportQuestion }) {
  const t = useTranslations("candidate.report");
  if (item.skipped) return null;
  return (
    <dl className="space-y-3 text-sm leading-relaxed">
      <div className="space-y-1">
        <dt className="font-semibold">{t("answer")}</dt>
        <dd className="wrap-anywhere whitespace-pre-line text-muted-foreground">
          {item.answer ?? t("noAnswer")}
        </dd>
      </div>
    </dl>
  );
}

// An interview the Candidate left, that ended without activity, that ran out of time or that the
// interviewer stopped early (KAN-392) says so, with how many core questions were answered. Unanswered questions have no entry in the list and are not scored.
const endKey = {
  left: "left",
  abandoned: "abandoned",
  timed_out: "timedOut",
  stopped_early: "stoppedEarly",
} as const;

function EndNotice({ report }: { report: Report }) {
  const t = useTranslations("candidate.report.end");
  const fmt = useFormatters();
  const reason = report.end_reason;
  if (
    reason !== "left" &&
    reason !== "abandoned" &&
    reason !== "timed_out" &&
    reason !== "stopped_early"
  )
    return null;
  const total = report.question_count;
  const answered = report.questions
    ? report.questions.filter(
        (item) => item.kind === "core" && item.answer !== null,
      ).length
    : null;
  return (
    <section
      aria-labelledby="report-end-title"
      data-testid="report-end-notice"
      className="rounded-xl bg-muted p-4 sm:p-5"
    >
      <div className="flex items-start gap-2.5">
        <Info
          className="mt-0.5 size-4 shrink-0 text-brand-primary-ink"
          aria-hidden="true"
        />
        <div className="min-w-0 space-y-2">
          <h2 id="report-end-title" className="font-bold">
            {t(`${endKey[reason]}Title`)}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t(`${endKey[reason]}Text`)}
          </p>
          {answered !== null && total !== undefined && total > 0 ? (
            <p className="text-sm text-muted-foreground tabular-nums">
              {t("answered", {
                answered: fmt.number(answered),
                total: fmt.number(total),
                unanswered: Math.max(total - answered, 0),
              })}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function StatusNotice({
  interviewId,
  status,
  onCheckAgain,
  checking,
  onRetryEvaluation,
  retryingEvaluation,
  retryEvaluationError,
}: {
  interviewId: string;
  status: Report["status"];
  onCheckAgain: () => void;
  checking: boolean;
  onRetryEvaluation?: () => void;
  retryingEvaluation: boolean;
  retryEvaluationError: string | null;
}) {
  const t = useTranslations("candidate.report");
  if (status === "completed") return null;
  if (status === "failed")
    return (
      <ErrorState
        variant="compact"
        title={t("notice.failed.title")}
        description={t("notice.failed.text")}
        onRetry={onRetryEvaluation}
        retryLabel={t("retryEvaluation")}
        isRetrying={retryingEvaluation}
      >
        {retryEvaluationError && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {retryEvaluationError}
          </p>
        )}
      </ErrorState>
    );
  if (status === "pending")
    return (
      <section
        className="overflow-hidden rounded-2xl bg-card shadow-card ring-1 ring-border/70"
        aria-label={t("notice.pending.title")}
      >
        <AiLoader
          stage="evaluating"
          variant="inline"
          headingLevel={2}
          title={t("notice.pending.title")}
          description={t("notice.pending.text")}
          className="p-4 sm:p-6"
        />
        <div className="border-t bg-muted/25 px-4 py-3 sm:px-6">
          <p role="status" className="text-sm text-muted-foreground">
            {t("autoRefresh")}
          </p>
        </div>
      </section>
    );

  return (
    <section
      aria-labelledby="report-status-title"
      className="rounded-xl bg-muted p-4 sm:p-5"
    >
      <h2 id="report-status-title" className="font-bold">
        {t(`notice.${status}.title`)}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {t(`notice.${status}.text`)}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button asChild className="min-h-11 gap-2 text-sm">
          <Link href={routes.interviews.room(interviewId)}>
            <Play className="size-4" aria-hidden="true" />
            {t("continueInterview")}
          </Link>
        </Button>
        <RotateButton
          className="min-h-11 bg-background text-sm"
          label={t("checkAgain")}
          busy={checking}
          onClick={onCheckAgain}
        />
      </div>
    </section>
  );
}
