"use client";
import { usePlaceName } from "@/features/locations/places";
import { ErrorState } from "@/components/ui/error-state";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  BriefcaseBusiness,
  CheckCircle2,
  CircleAlert,
  ExternalLink,
  Gavel,
  History,
  Info,
  ListChecks,
  LoaderCircle,
  MessageSquare,
  MessagesSquare,
  Scale,
  XCircle,
} from "lucide-react";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { SectionHeading } from "@/components/ui/section-heading";
import { Textarea } from "@/components/ui/textarea";
import { MetricCoverage } from "@/components/feedback/metric-coverage";
import { PolicyRules } from "@/components/feedback/policy-rules";
import { Skeleton } from "@/components/ui/skeleton";
import { coverageBlocks } from "@/lib/api/coverage-schema";
import { salaryRange } from "@/lib/salary/salary-range";
import { cn } from "@/lib/utils";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  approvePosting,
  commentQuestion,
  getPosting,
  moderationKeys,
  rejectPosting,
} from "../api/moderation";
import type { RejectValues, ReviewPosting } from "../schemas/moderation-schema";
import { apiError, isAccessDenied } from "../utils/api-error";
import { webUrl } from "../utils/web-url";
import { AIReviewPanel } from "./ai-review-panel";
import { DecisionDialog, type Decision } from "./decision-dialog";
import { JdViewer } from "./jd-viewer";
import { PolicyLink } from "./policy-link";
import { PostingStatus } from "./posting-status";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useEmploymentType } from "@/lib/i18n/employment-type";
import { useSeniorityLevel } from "@/lib/i18n/seniority-level";
import { PageHeader } from "@/components/layout/page-header";
import { subjectTone } from "@/lib/tone";
import {
  DEFAULT_EARLY_STOP_RUN,
  EARLY_STOP_OFF,
} from "@/features/recruiter/job-postings/schemas/job-posting-schema";
import { useBreadcrumbLabel } from "@/components/layout/breadcrumb-labels";

type DecisionInput =
  { decision: "approve" } | ({ decision: "reject" } & RejectValues);

export function PostingReview({
  id,
  backQuery,
}: {
  id: string;
  backQuery: string;
}) {
  const t = useTranslations("admin.moderation.review");
  const tCommon = useTranslations("common");
  const errorMessage = useApiErrorMessage();
  const user = useSessionUser();
  const cache = useQueryClient();
  const key = moderationKeys.detail(user.id, id);
  const [decision, setDecision] = useState<Decision | null>(null);
  // Kept as the error, not text, so the notice follows the language switcher.
  const [notice, setNotice] = useState<{ error: unknown } | null>(null);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getPosting(id, signal),
    refetchOnMount: "always",
    retry: false,
  });
  useBreadcrumbLabel(id, query.data?.title);
  const decide = useMutation({
    mutationFn: (input: DecisionInput) =>
      input.decision === "approve"
        ? approvePosting(id)
        : rejectPosting(id, input.reject_reason, input.rule_ids),
    retry: false,
    onSuccess: async (posting, input) => {
      await cache.cancelQueries({ queryKey: key });
      cache.setQueryData(key, posting);
      void cache.invalidateQueries({ queryKey: moderationKeys.lists(user.id) });
      void cache.invalidateQueries({ queryKey: ["admin", "overview"] });
      setDecision(null);
      setNotice(null);
      gooeyToast.success(
        input.decision === "approve"
          ? t("toast.approvedTitle")
          : t("toast.rejectedTitle"),
        {
          description:
            input.decision === "approve"
              ? t("toast.approvedDescription")
              : t("toast.rejectedDescription"),
        },
      );
    },
    onError: (error) => {
      const { status } = apiError(error);
      if (status === 409) {
        // Someone else decided first, or the bank is empty: show why and reload the truth.
        setDecision(null);
        setNotice({ error });
        void cache.invalidateQueries({ queryKey: key });
        void cache.invalidateQueries({
          queryKey: moderationKeys.lists(user.id),
        });
      }
    },
  });
  const denied = isAccessDenied(query.error) || isAccessDenied(decide.error);
  useEffect(() => {
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);

  const backHref = `${routes.admin.jobPostings}${backQuery ? `?${backQuery}` : ""}`;
  const dialogError =
    decision && decide.isError && apiError(decide.error).status !== 409
      ? decide.error
      : null;

  return (
    <section className="w-full space-y-6">
      <Link
        href={backHref}
        className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("back")}
      </Link>

      {query.isPending ? (
        <div role="status" className="space-y-4">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-96 rounded-xl" />
          <span className="sr-only">{t("loading")}</span>
        </div>
      ) : denied ? (
        <ErrorState
          headingLevel={1}
          statusCode={403}
          title={t("denied.title")}
          description={t("denied.description")}
        />
      ) : query.isError ? (
        <ErrorState
          headingLevel={1}
          statusCode={apiError(query.error).status === 404 ? 404 : undefined}
          title={
            apiError(query.error).status === 404
              ? t("notFound.title")
              : t("loadFailed.title")
          }
          description={
            apiError(query.error).status === 404
              ? t("notFound.description")
              : tCommon("messages.tryAgainLater")
          }
          onRetry={
            apiError(query.error).status !== 404
              ? () => void query.refetch()
              : undefined
          }
          retryLabel={tCommon("actions.tryAgain")}
          isRetrying={query.isFetching}
        />
      ) : (
        <>
          <PageHeader
            title={query.data.title}
            icon={BriefcaseBusiness}
            tone={subjectTone.role}
            meta={
              <>
                {/* A pending posting is in the queue only once submitted; before that it is not
                  "Pending review" yet. */}
                {query.data.status === "pending" &&
                !query.data.review_submitted ? (
                  <span>{t("preparing")}</span>
                ) : (
                  <PostingStatus
                    status={query.data.status}
                    isResubmission={query.data.is_resubmission}
                  />
                )}
              </>
            }
          />

          {notice && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/30 p-3 text-sm"
            >
              <CircleAlert
                className="mt-0.5 size-4 shrink-0 text-destructive"
                aria-hidden
              />
              {errorMessage(notice.error, t("conflict"))}
            </p>
          )}

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="space-y-6">
              {query.data.is_resubmission && query.data.last_reject_reason && (
                <div
                  role="note"
                  className="rounded-xl bg-brand-secondary/60 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-brand-primary-ink">
                      <History className="size-4 shrink-0" aria-hidden />
                      <span>{t("resubmission.title")}</span>
                    </div>
                    {query.data.submission_count &&
                      query.data.submission_count > 1 && (
                        <Badge
                          variant="secondary"
                          className="rounded-full bg-primary/15 text-xs text-brand-primary-ink"
                        >
                          {t("resubmission.attempt", {
                            count: query.data.submission_count,
                          })}
                        </Badge>
                      )}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("resubmission.hint")}
                  </p>
                  <div className="mt-3 space-y-1">
                    <p className="text-xs font-semibold text-muted-foreground">
                      {t("resubmission.previousReason")}
                    </p>
                    <blockquote className="rounded-lg border border-primary/20 bg-card/80 px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                      {query.data.last_reject_reason}
                    </blockquote>
                  </div>
                  <PolicyRules
                    ruleIds={query.data.last_reject_rule_ids ?? []}
                    label={t("resubmission.previousRules")}
                    className="mt-3"
                  />
                </div>
              )}
              <AIReviewPanel posting={query.data} />
              <PostingDossier posting={query.data} />
              <MetricCoverage coverage={query.data.coverage} audience="admin" />
              <ReviewQuestionsCard posting={query.data} />
              <section className="rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5">
                <JdViewer
                  contentPath={query.data.content_path}
                  documentUrl={query.data.document_url}
                  rawText={query.data.raw_text}
                />
              </section>
            </div>
            <div className="space-y-6">
              <DecisionPanel
                posting={query.data}
                onDecide={(next) => {
                  decide.reset();
                  setDecision(next);
                }}
              />
              <DetailsCard posting={query.data} />
            </div>
          </div>

          <DecisionDialog
            decision={decision}
            title={query.data.title}
            review={query.data.ai_review}
            pending={decide.isPending}
            error={dialogError}
            onCancel={() => setDecision(null)}
            onApprove={() => decide.mutate({ decision: "approve" })}
            onReject={(values) =>
              decide.mutate({ decision: "reject", ...values })
            }
          />
        </>
      )}
    </section>
  );
}

function DecisionPanel({
  posting,
  onDecide,
}: {
  posting: ReviewPosting;
  onDecide: (decision: Decision) => void;
}) {
  const t = useTranslations("admin.moderation.review.decision");
  const tCoverage = useTranslations("common.coverage");
  const fmt = useFormatters();
  const count = posting.core_question_count;
  // A posting still being prepared cannot be decided; approval also needs questions, and a bank that
  // measures every metric the posting is scored on (the server refuses it otherwise, KAN-377).
  const notSubmitted = !posting.review_submitted;
  const uncovered = coverageBlocks(posting.coverage);
  const gradingIncomplete = (posting.grading_incomplete_count ?? 0) > 0;
  const approveBlocked =
    notSubmitted || count === 0 || uncovered || gradingIncomplete;
  return (
    <section
      aria-labelledby="decision-heading"
      className="space-y-4 rounded-2xl p-5 bg-card shadow-card ring-1 ring-border/70"
    >
      <SectionHeading
        size="lg"
        id="decision-heading"
        icon={Gavel}
        title={t("heading")}
      />
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">{t("questionBank")}</p>
        <p className="text-sm">
          <span className="text-2xl font-heading font-extrabold tabular-nums">
            {fmt.number(count)}
          </span>{" "}
          {t("coreQuestions", { count })}
        </p>
      </div>
      {posting.status !== "pending" ? (
        <>
          <p className="text-sm text-muted-foreground">
            {t("decided")}
            {posting.status === "rejected" && posting.reject_reason && (
              <>
                {" "}
                {t("reasonGiven")}{" "}
                <span className="whitespace-pre-line text-foreground [overflow-wrap:anywhere]">
                  “{posting.reject_reason}”
                </span>
              </>
            )}
          </p>
          {posting.status === "rejected" && (
            <PolicyRules
              ruleIds={posting.reject_rule_ids ?? []}
              label={t("rulesCited")}
            />
          )}
        </>
      ) : (
        <>
          {approveBlocked && (
            <p id="approve-blocked" className="text-sm text-muted-foreground">
              {notSubmitted
                ? t("notSubmitted")
                : count === 0
                  ? t("noQuestions")
                  : gradingIncomplete
                    ? t("gradingIncomplete", {
                        count: posting.grading_incomplete_count ?? 0,
                      })
                    : tCoverage("blockedAdmin")}
            </p>
          )}
          <div className="flex flex-col gap-2">
            <Button
              className="h-10 rounded-full"
              disabled={approveBlocked}
              aria-describedby={approveBlocked ? "approve-blocked" : undefined}
              onClick={() => onDecide("approve")}
            >
              <CheckCircle2 className="size-4" aria-hidden />
              {t("approve")}
            </Button>
            <Button
              variant="destructive"
              className="h-10 rounded-full"
              disabled={notSubmitted}
              aria-describedby={notSubmitted ? "approve-blocked" : undefined}
              onClick={() => onDecide("reject")}
            >
              <XCircle className="size-4" aria-hidden />
              {t("reject")}
            </Button>
          </div>
          <p className="text-center text-sm">
            <PolicyLink />
          </p>
        </>
      )}
    </section>
  );
}

function DetailsCard({ posting }: { posting: ReviewPosting }) {
  const employmentType = useEmploymentType();
  const seniorityLevel = useSeniorityLevel();
  const placeName = usePlaceName();
  const t = useTranslations("admin.moderation.review.details");
  const tCommon = useTranslations("common");
  const fmt = useFormatters();
  const rows: [string, ReactNode][] = [
    [
      t("recruiter"),
      <>
        {posting.recruiter.name}
        <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {posting.recruiter.email}
        </span>
      </>,
    ],
    [
      t("created"),
      <time key="t" dateTime={posting.created_at}>
        {fmt.date(posting.created_at, "moment")}
      </time>,
    ],
    [t("company"), posting.company_name ?? null],
    [
      t("website"),
      posting.company_website && <Website address={posting.company_website} />,
    ],
    [
      t("seniority"),
      posting.seniority_level && seniorityLevel(posting.seniority_level),
    ],
    [t("location"), placeName(posting.location)],
    [
      t("employmentType"),
      posting.employment_type && employmentType(posting.employment_type),
    ],
    [
      t("salary"),
      salaryRange(posting, fmt, {
        from: (amount) => t("salaryFrom", { amount }),
        upTo: (amount) => t("salaryUpTo", { amount }),
      }),
    ],
    [
      t("interviewSlots"),
      posting.interview_slot === null
        ? null
        : fmt.number(posting.interview_slot),
    ],
    [
      t("interviewDuration"),
      posting.interview_duration === null
        ? null
        : t("minutes", { minutes: posting.interview_duration }),
    ],
    [
      t("earlyStop"),
      posting.early_stop_run === EARLY_STOP_OFF
        ? t("earlyStopOff")
        : t("earlyStopRun", {
            count: posting.early_stop_run ?? DEFAULT_EARLY_STOP_RUN,
          }),
    ],
    [t("avatar"), posting.required_avatar?.name ?? null],
    [t("voice"), posting.required_voice?.name ?? null],
    [
      t("policyAccepted"),
      posting.policy_accepted_version && posting.policy_accepted_at ? (
        <>
          {t("policyVersion", { version: posting.policy_accepted_version })}
          <time
            dateTime={posting.policy_accepted_at}
            className="block text-xs text-muted-foreground"
          >
            {fmt.date(posting.policy_accepted_at, "moment")}
          </time>
        </>
      ) : (
        // Submitted before the policy existed.
        <span className="text-muted-foreground">{t("notRecorded")}</span>
      ),
    ],
  ];
  return (
    <Card>
      <CardHeader>
        <SectionHeading size="lg" icon={Info} title={t("title")} />
      </CardHeader>
      <CardContent>
        <dl className="divide-y text-sm">
          {rows.map(([label, value]) => (
            <div
              key={label}
              className="grid grid-cols-[minmax(6.5rem,8.5rem)_minmax(0,1fr)] gap-3 py-2.5"
            >
              <dt className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">
                {label}
              </dt>
              <dd className="min-w-0 [overflow-wrap:anywhere]">
                {value || (
                  <span className="text-muted-foreground">
                    {tCommon("labels.notSet")}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

// The recruiter's own text, so it is a link only when it is a web address.
function Website({ address }: { address: string }) {
  const t = useTranslations("common.labels");
  const url = webUrl(address);
  if (!url) return address;
  return (
    <a
      href={url.href}
      target="_blank"
      rel="noopener noreferrer"
      className="rounded-sm text-brand-primary-ink underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {address}
      <ExternalLink
        className="ml-1 inline size-3.5 align-[-0.125em]"
        aria-hidden
      />{" "}
      <span className="sr-only">{t("opensInNewTab")}</span>
    </a>
  );
}

function PostingDossier({ posting }: { posting: ReviewPosting }) {
  const t = useTranslations("admin.moderation.review.dossier");
  const fmt = useFormatters();
  const evaluation = posting.evaluation;
  return (
    <>
      <section
        aria-labelledby="confirmed-requirements-heading"
        className="space-y-4 rounded-2xl p-5 bg-card shadow-card ring-1 ring-border/70"
      >
        <SectionHeading
          size="lg"
          id="confirmed-requirements-heading"
          icon={ListChecks}
          title={t("requirementsTitle")}
          hint={t("requirementsDescription")}
        />
        {posting.requirements && posting.requirements.length > 0 ? (
          <ul className="divide-y text-sm">
            {posting.requirements.map((requirement, index) => (
              <li
                key={`${requirement.target}-${requirement.name}-${index}`}
                className="flex flex-wrap justify-between gap-2 py-2"
              >
                <span className="font-medium">{requirement.name}</span>
                <span className="text-muted-foreground">
                  <span className="capitalize">
                    {requirement.target.replaceAll("_", " ")}
                  </span>
                  {" · "}
                  {t(`requirementType.${requirement.type}`)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("requirementsEmpty")}
          </p>
        )}
        {posting.refinement_note && (
          <div className="space-y-1 text-sm">
            <h3 className="font-medium">{t("guidance")}</h3>
            <p className="whitespace-pre-wrap text-muted-foreground">
              {posting.refinement_note}
            </p>
          </div>
        )}
      </section>
      <section
        aria-labelledby="review-evaluation-heading"
        className="space-y-4 rounded-2xl p-5 bg-card shadow-card ring-1 ring-border/70"
      >
        <SectionHeading
          size="lg"
          id="review-evaluation-heading"
          icon={Scale}
          title={t("evaluationTitle")}
          hint={
            evaluation
              ? evaluation.using_defaults
                ? t("evaluationDefaults")
                : t("evaluationCustom")
              : undefined
          }
        />
        {evaluation ? (
          <>
            <dl className="divide-y text-sm">
              {evaluation.weights.map((weight) => (
                <div
                  key={weight.metric_id}
                  className="flex justify-between gap-4 py-2"
                >
                  <dt>{weight.name}</dt>
                  <dd className="tabular-nums">
                    {t(evaluation.total > 0 ? "weightPercent" : "weightPlain", {
                      value: fmt.number(weight.percentage, {
                        maximumFractionDigits: 2,
                      }),
                    })}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("evaluationUnavailable")}
          </p>
        )}
      </section>
    </>
  );
}

const QUESTIONS_PAGE_SIZE = 10;

function ReviewQuestionsCard({ posting }: { posting: ReviewPosting }) {
  const t = useTranslations("admin.moderation.review.questions");
  const tCommon = useTranslations("common");
  const errorMessage = useApiErrorMessage();
  const user = useSessionUser();
  const cache = useQueryClient();
  const questions = posting.questions ?? [];
  const [page, setPage] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const commentMut = useMutation({
    mutationFn: (input: { questionId: string; comment: string }) =>
      commentQuestion(posting.id, input.questionId, input.comment),
    onSuccess: (result) => {
      const detailKey = moderationKeys.detail(user.id, posting.id);
      cache.setQueryData<ReviewPosting>(detailKey, (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          questions: (prev.questions ?? []).map((q) =>
            q.id === result.question_id
              ? { ...q, admin_comment: result.admin_comment }
              : q,
          ),
        };
      });
      setEditingId(null);
      setDraft("");
      gooeyToast.success(
        result.admin_comment ? t("commentSaved") : t("commentRemoved"),
      );
    },
    onError: (err) => {
      gooeyToast.error(errorMessage(err, t("commentFailed")));
    },
  });

  const commentedCount = questions.filter((q) =>
    Boolean(q.admin_comment?.trim()),
  ).length;
  const totalPages = Math.max(
    1,
    Math.ceil(questions.length / QUESTIONS_PAGE_SIZE),
  );
  const safePage = page >= totalPages ? 0 : page;
  const start = safePage * QUESTIONS_PAGE_SIZE;
  const pageItems = questions.slice(start, start + QUESTIONS_PAGE_SIZE);

  return (
    <section
      aria-labelledby="review-questions-heading"
      className="space-y-4 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <SectionHeading
          size="lg"
          id="review-questions-heading"
          icon={MessagesSquare}
          title={t("title")}
          hint={t("description")}
        />
        <div className="flex items-center gap-2">
          {commentedCount > 0 && (
            <Badge
              variant="outline"
              className="gap-1 border-tone-sun/25 bg-tone-sun-soft text-xs font-medium text-tone-sun"
            >
              <MessageSquare className="size-3" aria-hidden />
              {t("commentedCount", { count: commentedCount })}
            </Badge>
          )}
          <Badge variant="outline" className="font-semibold tabular-nums">
            {posting.core_question_count}
          </Badge>
        </div>
      </div>

      {questions.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <>
          <ol className="divide-y rounded-lg border">
            {pageItems.map((q, idx) => {
              const isEditing = editingId === q.id;
              const hasComment = Boolean(q.admin_comment?.trim());
              return (
                <li
                  key={q.id}
                  className={cn(
                    "space-y-2.5 px-4 py-3.5",
                    hasComment && "bg-tone-sun-soft/40",
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <span className="pt-0.5 text-xs font-semibold text-muted-foreground tabular-nums">
                        {start + idx + 1}.
                      </span>
                      <p className="text-sm leading-snug font-semibold text-foreground [overflow-wrap:anywhere]">
                        {q.content}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className={cn(
                          "gap-1 text-xs font-medium",
                          q.grading_incomplete
                            ? "border-tone-sun/25 bg-tone-sun-soft text-tone-sun" // gate-ignore: semantic warning chip
                            : "border-(--rolecue-cue-green)/30 bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink)",
                        )}
                      >
                        {q.grading_incomplete ? (
                          <AlertTriangle className="size-3" aria-hidden />
                        ) : (
                          <CheckCircle2 className="size-3" aria-hidden />
                        )}
                        {q.grading_incomplete ? t("incomplete") : t("ready")}
                      </Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 gap-1 rounded-full px-2.5 text-xs text-muted-foreground hover:text-foreground"
                        disabled={commentMut.isPending}
                        onClick={() => {
                          if (isEditing) {
                            setEditingId(null);
                            setDraft("");
                          } else {
                            setEditingId(q.id);
                            setDraft(q.admin_comment ?? "");
                          }
                        }}
                      >
                        <MessageSquare className="size-3.5" aria-hidden />
                        {hasComment ? t("editComment") : t("addComment")}
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-2 pl-6">
                    {q.expected_answer ? (
                      <p className="rounded-lg bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
                        <span className="font-semibold text-foreground">
                          {t("referenceAnswer")}:{" "}
                        </span>
                        {q.expected_answer}
                      </p>
                    ) : (
                      <p className="text-xs text-tone-sun">{t("noAnswer")}</p>
                    )}

                    {hasComment && !isEditing && (
                      <div className="rounded-lg border border-tone-sun/25 bg-tone-sun-soft px-3 py-2 text-xs leading-relaxed text-tone-sun">
                        <span className="font-semibold">
                          {t("commentLabel")}:{" "}
                        </span>
                        <span className="whitespace-pre-wrap">
                          {q.admin_comment}
                        </span>
                      </div>
                    )}

                    {isEditing && (
                      <div className="space-y-2 rounded-xl bg-muted p-3">
                        <Textarea
                          aria-label={t("commentLabel")}
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          placeholder={t("commentPlaceholder")}
                          rows={2}
                          maxLength={1000}
                          className="min-h-16 bg-card text-xs"
                          disabled={commentMut.isPending}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            {hasComment && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-8 rounded-full px-3 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                                disabled={commentMut.isPending}
                                onClick={() =>
                                  commentMut.mutate({
                                    questionId: q.id,
                                    comment: "",
                                  })
                                }
                              >
                                {t("clearComment")}
                              </Button>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 rounded-full px-3 text-xs"
                              disabled={commentMut.isPending}
                              onClick={() => {
                                setEditingId(null);
                                setDraft("");
                              }}
                            >
                              {tCommon("actions.cancel")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              className="h-8 rounded-full px-3.5 text-xs"
                              disabled={commentMut.isPending}
                              aria-busy={commentMut.isPending}
                              onClick={() =>
                                commentMut.mutate({
                                  questionId: q.id,
                                  comment: draft,
                                })
                              }
                            >
                              {commentMut.isPending && (
                                <LoaderCircle
                                  className="size-3.5 animate-spin motion-reduce:animate-none"
                                  aria-hidden
                                />
                              )}
                              {t("saveComment")}
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-xs text-muted-foreground tabular-nums">
                {t("pagination", {
                  from: start + 1,
                  to: Math.min(start + QUESTIONS_PAGE_SIZE, questions.length),
                  total: questions.length,
                })}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 px-3 text-xs"
                  disabled={safePage === 0}
                  onClick={() => setPage(Math.max(0, safePage - 1))}
                >
                  {t("previous")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 px-3 text-xs"
                  disabled={safePage + 1 >= totalPages}
                  onClick={() => setPage(safePage + 1)}
                >
                  {t("next")}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
