import { AiLoader } from "@/components/ui/ai-loader";
import { RotateButton } from "@/components/ui/rotate-button";
import { ErrorState } from "@/components/ui/error-state";
import { ReportExport } from "./report-export";
import type { ReactNode } from "react";
import { FileText, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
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
  autoRefresh = false,
}: {
  report: Report;
  onCheckAgain: () => void;
  checking: boolean;
  /** The page refetches by itself while evaluation is pending (bounded). */
  autoRefresh?: boolean;
}) {
  const t = useTranslations("candidate.report");
  const fmt = useFormatters();
  const { type, status } = report;
  const finished = status === "completed";

  return (
    <div className="space-y-5 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-2.5">
          <p className="flex items-center gap-2 text-sm font-medium text-rolecue-brand">
            <FileText className="size-4 shrink-0" aria-hidden="true" />
            {t("eyebrow")}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            {t(`type.${type}`)}
          </h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
            <Badge
              aria-live="polite"
              variant={finished ? "positive" : "outline"}
              className={
                status === "pending"
                  ? "border-rolecue-brand/20 bg-rolecue-brand/8 text-rolecue-brand"
                  : undefined
              }
            >
              {t(`status.${status}`)}
            </Badge>
            <span className="tabular-nums">
              {t.rich("startedAt", {
                when: formatInterviewTime(report.started_at, fmt),
                ...timeTag(report.started_at),
              })}
            </span>
            {report.completed_at && (
              <span className="tabular-nums">
                {t.rich("completedAt", {
                  when: formatInterviewTime(report.completed_at, fmt),
                  ...timeTag(report.completed_at),
                })}
              </span>
            )}
          </div>
        </div>
        <ReportExport report={report} />
      </header>

      {finished && type === "practice" && report.injection_flagged && (
        <Alert className="border-amber-600/25 bg-amber-500/5">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("flagged.title")}</AlertTitle>
          <AlertDescription>{t("flagged.description")}</AlertDescription>
        </Alert>
      )}
      {finished && type === "practice" && !report.injection_flagged && (
        <PostSessionDeltaCard interviewId={report.interview_id} />
      )}

      <EndNotice report={report} />

      <StatusNotice
        status={status}
        onCheckAgain={onCheckAgain}
        checking={checking}
        autoRefresh={autoRefresh}
      />

      {finished && (report.scoring || report.summary) ? (
        <Card className="rounded-3xl border py-0 shadow-xs ring-0">
          <CardContent className="p-4 sm:p-6">
            {report.scoring ? (
              <ScoringSummary report={report} presentation="candidate" />
            ) : report.summary ? (
              <div className="space-y-2">
                <h2 className="text-lg font-semibold tracking-tight">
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

      {finished && (report.questions?.length || report.unanswered_question) ? (
        <Card className="gap-0 rounded-3xl border py-0 shadow-xs ring-0">
          <CardHeader className="border-b px-4 py-4 sm:px-6">
            <h2 className="text-lg font-semibold tracking-tight">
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
                    <h3 className="flex items-start gap-2.5 text-base leading-snug font-semibold wrap-anywhere">
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-xs text-muted-foreground tabular-nums">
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
                        <ol className="space-y-4 rounded-xl border bg-muted/25 p-3 sm:p-4">
                          {followUps.map((item) => (
                            <li key={item.position} className="space-y-2">
                              <h4 className="text-sm font-medium wrap-anywhere">
                                <Badge variant="secondary" className="me-2">
                                  {t("followUp")}
                                </Badge>
                                {item.question}
                              </h4>
                              <TurnDetails item={item} />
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
                <UnansweredItem question={report.unanswered_question} />
              )}
            </ol>
          </CardContent>
        </Card>
      ) : null}

      {finished && type === "recruitment" && !report.breakdown ? (
        <p className="text-sm text-muted-foreground">{t("recruitmentNote")}</p>
      ) : null}
    </div>
  );
}

// The question that was open when the session ended: it has no answer, and says why.
function UnansweredItem({
  question,
}: {
  question: NonNullable<Report["unanswered_question"]>;
}) {
  const t = useTranslations("candidate.report.scoring.unanswered");
  const fmt = useFormatters();
  return (
    <li
      className="space-y-3 px-4 py-4 sm:px-6 sm:py-5"
      data-testid="report-unanswered"
    >
      <h3 className="flex items-start gap-2.5 text-base leading-snug font-semibold wrap-anywhere">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-xs text-muted-foreground tabular-nums">
          {fmt.number(question.question_number)}
        </span>
        <span className="min-w-0 self-center">{question.question}</span>
      </h3>
      <p className="text-sm text-muted-foreground sm:ms-10.5">
        {t(question.reason)}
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

// The Candidate's answer to one question and its feedback once evaluated.
function TurnDetails({ item }: { item: ReportQuestion }) {
  const t = useTranslations("candidate.report");
  return (
    <dl className="space-y-3 text-sm leading-relaxed">
      <div className="space-y-1">
        <dt className="font-semibold">{t("answer")}</dt>
        <dd className="wrap-anywhere whitespace-pre-line text-muted-foreground">
          {item.skipped ? t("skipped") : (item.answer ?? t("noAnswer"))}
        </dd>
      </div>
      {item.feedback && (
        <div className="space-y-1 rounded-xl bg-rolecue-brand/5 px-3 py-2.5">
          <dt className="font-semibold text-rolecue-brand">{t("feedback")}</dt>
          <dd className="wrap-anywhere whitespace-pre-line text-muted-foreground">
            {item.feedback}
          </dd>
        </div>
      )}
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
      className="rounded-2xl border bg-muted/40 p-4 sm:p-5"
    >
      <h2 id="report-end-title" className="font-semibold">
        {t(`${endKey[reason]}Title`)}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {t(`${endKey[reason]}Text`)}
      </p>
      {answered !== null && total !== undefined && total > 0 ? (
        <p className="mt-2 text-sm text-muted-foreground tabular-nums">
          {t("answered", {
            answered: fmt.number(answered),
            total: fmt.number(total),
            unanswered: Math.max(total - answered, 0),
          })}
        </p>
      ) : null}
    </section>
  );
}

function StatusNotice({
  status,
  onCheckAgain,
  checking,
  autoRefresh,
}: {
  status: Report["status"];
  onCheckAgain: () => void;
  checking: boolean;
  autoRefresh: boolean;
}) {
  const t = useTranslations("candidate.report");
  if (status === "completed") return null;
  if (status === "failed")
    return (
      <ErrorState
        variant="compact"
        title={t("notice.failed.title")}
        description={t("notice.failed.text")}
      />
    );
  if (status === "pending")
    return (
      <section
        className="overflow-hidden rounded-3xl border bg-card shadow-xs"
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
        <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/25 px-4 py-3 sm:px-6">
          <p role="status" className="text-sm text-muted-foreground">
            {autoRefresh ? t("autoRefresh") : t("autoRefreshStopped")}
          </p>
          <RotateButton
            label={t("checkAgain")}
            busy={checking}
            onClick={onCheckAgain}
            className="min-h-11 rounded-xl text-sm"
          />
        </div>
      </section>
    );

  return (
    <section
      aria-labelledby="report-status-title"
      className="rounded-2xl border bg-muted/40 p-4 sm:p-5"
    >
      <h2 id="report-status-title" className="font-semibold">
        {t(`notice.${status}.title`)}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {t(`notice.${status}.text`)}
      </p>
      <RotateButton
        className="mt-4 min-h-11 rounded-xl bg-background text-sm"
        label={t("checkAgain")}
        busy={checking}
        onClick={onCheckAgain}
      />
    </section>
  );
}
