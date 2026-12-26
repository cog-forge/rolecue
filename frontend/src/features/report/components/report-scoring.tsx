"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  CircleOff,
  Palette,
  SignalHigh,
  SignalLow,
  SignalMedium,
  TriangleAlert,
} from "lucide-react";
import { CountUp } from "@/components/motion/count-up";
import { Badge } from "@/components/ui/badge";
import { CometCard } from "@/components/ui/comet-card";
import type { InterviewDelta } from "@/features/analytics/api/analytics";
import { DeltaBadge } from "@/features/analytics/components/post-session-delta-card";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { Cue } from "@/components/cue/cue";
import { cn } from "@/lib/utils";
import type {
  GradedQuestion,
  Report,
  ReportCriterion,
  ReportMetric,
  ReportQuestion,
  UnansweredQuestion,
} from "../schemas/report-schema";
import {
  formatScore,
  overallFormula,
  uncoveredMetrics,
  weightShare,
} from "../utils/scoring";
import { GradePoints } from "./grade-points";
import { useGradeColours } from "./grade-bands-context";

// The rubric score explanation (KAN-337), shared by the Candidate's practice report and the Recruiter's
// application result. It reads only what the authorized report returned and renders the chain the server
// calculated: criterion points -> question metric -> session metric -> weighted overall. It never averages
// question totals and never shows an expected answer (the API does not return one).

type Scored = Pick<
  Report,
  "overall_score" | "scoring" | "breakdown" | "graded_questions"
>;

/** Overall with its outcome and formula, then the session metrics with their weights. */
export function ScoringSummary({
  report,
  presentation = "standard",
  interviewFacts,
  delta,
  next,
  countKey,
}: {
  report: Scored & Partial<Pick<Report, "summary">>;
  interviewFacts?: React.ReactNode;
  /** This session against the ones before it: how each metric moved, and whether Cue celebrates. */
  delta?: InterviewDelta;
  /** What to do after reading the score. */
  next?: React.ReactNode;
  /** Names the interview, for the owner's report: its score counts up the first time it is opened. */
  countKey?: string;
  presentation?: "standard" | "candidate";
}) {
  const t = useTranslations("candidate.report.scoring");
  const reportT = useTranslations("candidate.report");
  const fmt = useFormatters();
  const { scoring } = report;
  if (!scoring) return null;
  const breakdown = report.breakdown ?? [];
  const legacy = scoring.method === "legacy";
  const overall = report.overall_score;
  const formula = overallFormula(report, fmt.number);
  const missing = uncoveredMetrics(breakdown);
  const zeroed = (report.graded_questions ?? []).filter(
    (question) => question.counted_as_zero,
  );
  const zeroedNote = zeroed.length > 0 && (
    <p
      className="flex items-center gap-2.5 rounded-lg bg-tone-sun-soft px-3.5 py-3 text-sm leading-relaxed text-tone-sun"
      data-testid="unanswered-counted-zero"
    >
      <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
      {t("countedZeroSummary", {
        count: zeroed.length,
        numbers: fmt.list(
          zeroed.map((question) => fmt.number(question.question_number)),
        ),
      })}
    </p>
  );
  const candidate = presentation === "candidate";
  const recruiter = Boolean(interviewFacts);
  const MetricsTitle = candidate ? "h2" : "h3";
  const context = legacy ? (
    <p className="text-sm leading-relaxed text-muted-foreground">
      {t("legacy")}
    </p>
  ) : scoring.outcome === "partial" ? (
    <p className="text-sm leading-relaxed text-muted-foreground">
      {t("partial", {
        graded: fmt.number(scoring.graded_questions),
        assigned: fmt.number(scoring.assigned_questions),
      })}
    </p>
  ) : null;
  const calculation = formula && (
    <div
      className={cn(
        "bg-muted/50 p-3 text-sm",
        candidate ? "rounded-xl" : "rounded-lg",
      )}
    >
      {!candidate && !recruiter && (
        <p className="font-medium">{t("formulaTitle")}</p>
      )}
      <p className={cn("text-muted-foreground", !candidate && "mt-1")}>
        {t("formulaRule")}
      </p>
      <p
        className="mt-2 font-mono text-xs wrap-anywhere tabular-nums sm:text-sm"
        data-testid="overall-formula"
      >
        {formula}
      </p>
    </div>
  );
  const gradingNote = !legacy && (
    <p className="text-sm leading-relaxed text-muted-foreground">
      {t("graded", {
        graded: fmt.number(scoring.graded_questions),
        assigned: fmt.number(scoring.assigned_questions),
      })}
    </p>
  );
  const calibrationNote = (
    <p className="text-xs leading-relaxed text-muted-foreground">
      {t("uncalibrated")}
    </p>
  );
  const scoreContent = (
    <div
      className={cn(
        "min-w-0 space-y-3",
        candidate && "rounded-2xl bg-hero p-5 text-hero-foreground sm:p-6",
      )}
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2
          id="scoring-title"
          className={cn("text-base font-bold", candidate && "")}
        >
          {t("overall")}
        </h2>
        {scoring.outcome ? (
          <Badge
            variant={
              scoring.outcome === "complete"
                ? "positive"
                : scoring.outcome === "withheld"
                  ? "secondary"
                  : "outline"
            }
            className="gap-1"
            data-testid="scoring-outcome"
          >
            {scoring.outcome === "complete" ? (
              <CheckCircle2 className="size-3 shrink-0" aria-hidden="true" />
            ) : scoring.outcome === "withheld" ? (
              <CircleOff className="size-3 shrink-0" aria-hidden="true" />
            ) : (
              <CircleDashed className="size-3 shrink-0" aria-hidden="true" />
            )}
            {t(`outcome.${scoring.outcome}`)}
          </Badge>
        ) : null}
      </div>
      {overall !== null ? (
        <p
          className={cn(
            "font-heading text-5xl leading-none font-extrabold tabular-nums",
            recruiter && "text-rolecue-brand",
            candidate && "wrap-anywhere text-hero-foreground",
          )}
          data-testid="overall-score"
        >
          {countKey ? (
            <CountUp
              value={overall}
              once={countKey}
              format={(value) =>
                t("outOf100", { score: formatScore(value, fmt.number) })
              }
            />
          ) : (
            t("outOf100", { score: formatScore(overall, fmt.number) })
          )}
        </p>
      ) : (
        <div
          className={
            candidate ? "space-y-1" : "rounded-lg border border-dashed p-4"
          }
        >
          <p className="font-medium" data-testid="overall-withheld">
            {t("withheld.title")}
          </p>
          {scoring.withheld_reason ? (
            <p className="mt-1 text-sm leading-relaxed wrap-anywhere text-muted-foreground">
              {t(`withheld.${scoring.withheld_reason}`, {
                metrics: fmt.list(missing.map((metric) => metric.name)),
              })}
            </p>
          ) : null}
        </div>
      )}
      {!candidate && context}
      {!candidate && zeroedNote}
      {!candidate && !recruiter && calculation}
    </div>
  );
  const score = candidate ? (
    <CometCard rotateDepth={4} translateDepth={3} className="min-w-0">
      {scoreContent}
    </CometCard>
  ) : (
    scoreContent
  );

  return (
    <section
      aria-labelledby="scoring-title"
      data-testid="scoring-summary"
      className="space-y-5"
    >
      {recruiter ? (
        <div className="flex flex-wrap items-center gap-4 rounded-xl bg-rolecue-brand/5 p-4">
          <div className="min-w-0 flex-auto">{score}</div>
          <div className="min-w-0 flex-1 basis-56">{interviewFacts}</div>
        </div>
      ) : candidate && report.summary ? (
        <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-6">
          {score}
          <div className="flex min-w-0 items-start justify-between gap-6">
            <div className="min-w-0 space-y-2 md:py-4">
              <h2 className="text-xl leading-tight font-bold">
                {reportT("summary")}
              </h2>
              <p className="max-w-prose text-sm leading-relaxed wrap-anywhere whitespace-pre-line text-muted-foreground">
                {report.summary}
              </p>
              {next && <div className="pt-2">{next}</div>}
            </div>
            {(delta?.score_delta ?? 0) > 0 &&
              scoring.outcome === "complete" && (
                <Cue mood="cheer" className="hidden w-36 shrink-0 sm:block" />
              )}
          </div>
        </div>
      ) : (
        <>
          {score}
          {next}
        </>
      )}
      {candidate && context}
      {candidate && zeroedNote}
      {((!candidate && !recruiter) || breakdown.length > 0) && (
        <div className="space-y-3">
          <div>
            <MetricsTitle
              className={
                candidate || recruiter
                  ? "text-base font-semibold tracking-tight"
                  : "font-medium"
              }
            >
              {t("metrics")}
            </MetricsTitle>
            {!legacy && !candidate && !recruiter ? (
              <p className="text-sm text-muted-foreground">
                {t("metricsRule")}
              </p>
            ) : null}
          </div>
          <ul
            role="list"
            className={candidate ? "grid gap-3 sm:grid-cols-2" : "space-y-4"}
            data-testid="metric-list"
          >
            {breakdown.map((metric) => (
              <MetricRow
                key={metric.metric_id}
                metric={metric}
                total={scoring.weight_total}
                legacy={legacy}
                candidate={candidate}
                change={
                  delta?.metric_deltas?.find(
                    (item) => item.metric_name === metric.name,
                  )?.delta
                }
              />
            ))}
          </ul>
        </div>
      )}

      {candidate || recruiter ? (
        <details className="group rounded-xl bg-muted">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
            {t(formula ? "formulaTitle" : "aboutScores")}
            <ChevronDown
              className="size-4 shrink-0 text-muted-foreground group-open:rotate-180 motion-safe:transition-transform"
              aria-hidden="true"
            />
          </summary>
          <div className="space-y-3 border-t px-4 py-3">
            {calculation}
            {!legacy && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t("metricsRule")}
              </p>
            )}
            {gradingNote}
            {calibrationNote}
          </div>
        </details>
      ) : (
        <>
          {gradingNote}
          {calibrationNote}
        </>
      )}
    </section>
  );
}

function MetricRow({
  metric,
  total,
  legacy,
  candidate,
  change,
}: {
  metric: ReportMetric;
  total: number;
  legacy: boolean;
  candidate: boolean;
  /** Points gained or lost against the Candidate's earlier sessions. */
  change?: number | null;
}) {
  const t = useTranslations("candidate.report.scoring");
  const fmt = useFormatters();
  const weight = metric.weight ?? 0;
  return (
    <li
      className={cn(
        "min-w-0 space-y-2",
        candidate && "rounded-xl bg-muted p-4",
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
        <span className="font-medium [overflow-wrap:anywhere]">
          {metric.name}
        </span>
        <span className="flex items-center gap-2 tabular-nums">
          <DeltaBadge value={change ?? null} />
          {metric.score === null ? (
            <span className="text-muted-foreground">{t("noEvidence")}</span>
          ) : (
            t("outOf100", { score: formatScore(metric.score, fmt.number) })
          )}
        </span>
      </div>
      {metric.score !== null ? (
        <div
          role="progressbar"
          aria-label={metric.name}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={metric.score}
          aria-valuetext={t("outOf100", {
            score: formatScore(metric.score, fmt.number),
          })}
          className={cn(
            "h-2.5 w-full overflow-hidden rounded-full",
            candidate ? "bg-card" : "bg-secondary dark:bg-muted",
          )}
        >
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${metric.score}%` }}
          />
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="h-2 w-full rounded-full border border-dashed"
        />
      )}
      {!legacy ? (
        <p className="text-xs text-muted-foreground tabular-nums">
          {weight > 0
            ? t("weight", {
                share: fmt.percent(weightShare(weight, total)),
              })
            : t("notWeighted")}
          {" · "}
          {t("questionCount", { count: metric.question_count ?? 0 })}
        </p>
      ) : metric.evidence ? (
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
          <span className="font-medium">{t("evidence")}: </span>
          <q>{metric.evidence}</q>
        </p>
      ) : null}
    </li>
  );
}

/** How hard the question that was asked is (KAN-394). Nothing is shown for a report that does not carry it. */
export function DifficultyBadge({
  level,
  className,
}: {
  level: GradedQuestion["difficulty"];
  className?: string;
}) {
  const t = useTranslations("candidate.report.scoring");
  if (!level) return null;
  const Icon =
    level === "hard"
      ? SignalHigh
      : level === "medium"
        ? SignalMedium
        : SignalLow;
  const tone =
    level === "hard"
      ? "bg-tone-rose-soft text-tone-rose"
      : level === "medium"
        ? "bg-brand-secondary text-brand-secondary-foreground"
        : "bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink)";
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-full px-2.5 align-middle text-xs font-semibold",
        tone,
        className,
      )}
      data-testid="question-difficulty"
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      {t("difficulty", { level: t(`difficultyLevel.${level}`) })}
    </span>
  );
}

/**
 * How one core question was graded, as a disclosure: closed it says the points and the reference total;
 * open it lists the question metrics and each criterion with its points, quote and feedback.
 */
export function QuestionGrading({
  question,
  answer,
  unanswered,
}: {
  question: GradedQuestion;
  answer?: React.ReactNode;
  /** Set when this question is the one the session ended without an answer to. */
  unanswered?: UnansweredQuestion | null;
}) {
  const t = useTranslations("candidate.report.scoring");
  const fmt = useFormatters();
  if (question.status === "not_gradable")
    return (
      <p
        className="text-sm text-muted-foreground"
        data-testid="question-not-gradable"
      >
        {t("notGradable")}
      </p>
    );
  if (question.status === "skipped")
    return (
      <p
        className="text-sm text-muted-foreground"
        data-testid="question-skipped"
      >
        {t(question.max > 0 ? "skipped" : "skippedUnscored")}
      </p>
    );
  if (question.status === "not_answered")
    return (
      <p className="text-sm text-muted-foreground">
        {question.counted_as_zero
          ? t("notAnsweredZero")
          : unanswered?.question_number === question.question_number
            ? t(`unanswered.${unanswered.reason}`)
            : t("notAnswered")}
      </p>
    );
  return (
    <details
      className="group rounded-xl bg-muted"
      data-testid="question-grading"
    >
      <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none"
        />
        <span className="font-medium">{t("grading")}</span>
        <GradePoints earned={question.earned} max={question.max}>
          {t("points", {
            points: fmt.number(question.earned),
            max: fmt.number(question.max),
          })}
        </GradePoints>
      </summary>
      <div className="space-y-4 border-t px-3 py-3 text-sm">
        {answer}
        {question.rubric_name ? (
          <p className="text-muted-foreground [overflow-wrap:anywhere]">
            {t("rubric", { name: question.rubric_name })}
          </p>
        ) : null}
        {question.metrics.length > 0 ? (
          <div>
            <p className="font-medium">{t("questionMetrics")}</p>
            <ul className="mt-1 flex flex-wrap gap-2">
              {question.metrics.map((metric) => (
                <li
                  key={metric.metric_id}
                  className="rounded-md bg-muted px-2 py-1 text-xs tabular-nums"
                >
                  {t("questionMetric", {
                    name: metric.name,
                    earned: fmt.number(metric.earned),
                    max: fmt.number(metric.max),
                    score: formatScore(metric.score, fmt.number),
                  })}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <ol className="space-y-3">
          {question.criteria.map((criterion) => (
            <CriterionItem key={criterion.criterion_id} criterion={criterion} />
          ))}
        </ol>
      </div>
    </details>
  );
}

function CriterionItem({ criterion }: { criterion: ReportCriterion }) {
  const t = useTranslations("candidate.report.scoring");
  const fmt = useFormatters();
  const name =
    criterion.name || t("criterionFallback", { metric: criterion.metric_name });
  return (
    <li className="space-y-1" data-testid="criterion">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-medium [overflow-wrap:anywhere]">{name}</span>
        <GradePoints earned={criterion.points} max={criterion.max_points}>
          {t("points", {
            points: fmt.number(criterion.points),
            max: fmt.number(criterion.max_points),
          })}
        </GradePoints>
      </div>
      <p className="text-xs text-muted-foreground">{criterion.metric_name}</p>
      {criterion.evidence ? (
        <p className="text-muted-foreground [overflow-wrap:anywhere]">
          <span className="font-medium text-foreground">{t("evidence")}: </span>
          <q>{criterion.evidence}</q>
        </p>
      ) : (
        <p className="text-muted-foreground">{t("noQuote")}</p>
      )}
      {criterion.feedback ? (
        <p className="text-muted-foreground [overflow-wrap:anywhere]">
          <span className="font-medium text-foreground">{t("why")}: </span>
          {criterion.feedback}
        </p>
      ) : null}
    </li>
  );
}

/** Every assigned core question with its text (from the answered turns) and its grading. */
export function GradedQuestionList({
  graded,
  answerLabel,
  questions,
  unanswered,
}: {
  graded: readonly GradedQuestion[];
  answerLabel?: string;
  questions: readonly ReportQuestion[] | null;
  unanswered?: UnansweredQuestion | null;
}) {
  const t = useTranslations("candidate.report.scoring");
  const fmt = useFormatters();
  const { editHref } = useGradeColours();
  if (graded.length === 0) return null;
  return (
    <section aria-labelledby="graded-questions-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="graded-questions-title" className="text-lg font-bold">
          {t("byQuestion")}
        </h3>
        {editHref && (
          <Link
            href={editHref}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-transparent bg-brand-secondary px-3 py-1 text-xs font-semibold text-brand-secondary-foreground hover:bg-brand-primary hover:text-brand-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Palette className="size-3.5" aria-hidden />
            {t("editColours")}
          </Link>
        )}
      </div>
      <ol className="divide-y">
        {graded.map((item) => {
          const core = questions?.find(
            (turn) =>
              turn.kind === "core" &&
              turn.question_number === item.question_number,
          );
          return (
            <li
              key={item.question_number}
              className="space-y-3 py-4 first:pt-1 last:pb-0"
            >
              <p className="text-sm font-medium [overflow-wrap:anywhere]">
                <span className="font-semibold text-rolecue-brand tabular-nums">
                  {t("questionLabel", {
                    number: fmt.number(item.question_number),
                  })}
                </span>
                {core
                  ? ` ${core.question}`
                  : unanswered?.question_number === item.question_number
                    ? ` ${unanswered.question}`
                    : null}
                <DifficultyBadge level={item.difficulty} className="ml-2" />
              </p>
              <QuestionGrading
                question={item}
                unanswered={unanswered}
                answer={
                  answerLabel && core?.answer ? (
                    <div className="space-y-1 rounded-lg bg-muted/50 p-3">
                      <p className="font-medium">{answerLabel}</p>
                      <p className="leading-relaxed wrap-anywhere whitespace-pre-wrap">
                        {core.answer}
                      </p>
                    </div>
                  ) : null
                }
              />
            </li>
          );
        })}
      </ol>
    </section>
  );
}
