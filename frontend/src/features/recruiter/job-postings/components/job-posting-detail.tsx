"use client";
import { usePlaceName } from "@/features/locations/places";
import { ConfirmDialog as LeaveConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorState } from "@/components/ui/error-state";
import { levelLabel } from "../utils/levels";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Bot,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  FileText,
  LoaderCircle,
  MapPin,
  Mic,
  OctagonX,
  Sparkles,
  Users,
} from "lucide-react";
import { PolicyRules } from "@/components/feedback/policy-rules";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { coverageBlocks } from "@/lib/api/coverage-schema";
import { useUnsavedChangesGuard } from "@/lib/hooks/use-unsaved-changes-guard";
import { salaryRange } from "@/lib/salary/salary-range";
import { cn } from "@/lib/utils";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { dashboardKeys } from "@/features/recruiter/dashboard/api/dashboard";
import {
  capacityKeys,
  getCapacity,
} from "@/features/recruiter/capacity/api/capacity";
import { CapacityPanel } from "@/features/recruiter/capacity/components/capacity-panel";
import {
  checkQuestionImpact,
  getPosting,
  jobPostingKeys,
  resubmitPosting,
  submitPosting,
  updatePosting,
} from "../api/job-postings";
import {
  DEFAULT_EARLY_STOP_RUN,
  EARLY_STOP_OFF,
  draftBody,
  postingLocks,
  postingPatch,
  postingValues,
  withoutInputWarnings,
  type DraftBody,
  type JobPosting,
  type PostingPatch,
  type QuestionImpact,
} from "../schemas/job-posting-schema";
import {
  getBank,
  questionBankKeys,
} from "@/features/recruiter/question-bank/api/question-bank";
import { WithdrawSubmission } from "./withdraw-submission";
import { ReviewSubmissionDialog } from "@/features/recruiter/question-bank/components/review-submission-dialog";
import { apiError, isAccessDenied } from "../utils/api-error";
import { nextStep, primaryAction, statusLine } from "../utils/posting-guidance";
import { PostingApplications } from "./posting-applications";
import { JdDocumentLink } from "./jd-document-link";
import { PostingForm } from "./posting-form";
import {
  InputWarningsNotice,
  useKeepInputWarnings,
} from "./input-warnings-notice";
import { Notice } from "./notice";
import { PageHeader, pillClass } from "@/components/layout/page-header";
import { PostingProgress } from "./posting-progress";
import { PostingStatus } from "./posting-status";
import { PostingTabs } from "./posting-tabs";
import {
  QuestionImpactDialog,
  type QuestionChoice,
} from "./question-impact-dialog";
import { WithdrawReviewDialog } from "./withdraw-review-dialog";
import { RecruiterGoalIntelligencePanel } from "@/features/analytics/components/recruiter-goal-intelligence-panel";
import { PreFlightReadinessCard } from "@/features/analytics/components/preflight-readiness-card";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useEmploymentType } from "@/lib/i18n/employment-type";

// Codes after which the cached posting is stale: its status or question bank changed elsewhere.
// Refetching shows the server's truth and the matching locks.
const staleCodes = new Set([
  "QUESTION_BANK_LOCKED",
  "JOB_POSTING_NOT_EDITABLE",
  "JOB_POSTING_TEXT_LOCKED",
  "JOB_POSTING_REQUIREMENTS_LOCKED",
]);

const submitStaleCodes = new Set([
  "GRADING_CONFIG_INCOMPLETE",
  "METRIC_COVERAGE_INCOMPLETE",
  "QUESTION_BANK_NOT_READY",
  "JOB_POSTING_NOT_REJECTED",
  "JOB_POSTING_NOT_EDITABLE",
]);

const isUnaffected = (impact: QuestionImpact) =>
  impact.changes.length + impact.outdated_question_ids.length === 0;

export function JobPostingDetail({ postingId }: { postingId: string }) {
  const t = useTranslations("recruiter.postings.detail");
  const tCommon = useTranslations("common");
  const tp = useTranslations("recruiter.postings");
  const tImpact = useTranslations("recruiter.postings.questionImpact");
  const locale = useLocale();
  const tg = useTranslations("recruiter.postings.guidance");
  const tLeave = useTranslations("recruiter.postings.form.leaveDialog");
  const tQb = useTranslations("recruiter.questionBank");
  const th = useTranslations("recruiter.questionBank.hybrid");
  const errorMessage = useApiErrorMessage();
  const fmt = useFormatters();
  const user = useSessionUser();
  const cache = useQueryClient();
  const keepWarnings = useKeepInputWarnings();
  const key = jobPostingKeys.detail(user.id, postingId);
  const bankKey = questionBankKeys.detail(user.id, postingId);
  const [notice, setNotice] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  // Remounts the form with the saved values after each successful save.
  const [version, setVersion] = useState(0);
  // An edit of a rejected posting that changes what its questions were written from. It waits here for what AI
  // says about the questions and for the Recruiter's choice; undefined means AI is still reading.
  const [pendingQuestions, setPendingQuestions] = useState<{
    patch: PostingPatch;
    current: JobPosting;
    impact?: QuestionImpact | null;
  } | null>(null);
  const impactRequest = useRef<AbortController | null>(null);
  useEffect(() => () => impactRequest.current?.abort(), []);
  // Confirmation before saving role/interview changes when questions already exist, warning of potential inconsistency.
  const [pendingInconsistentSave, setPendingInconsistentSave] = useState<{
    patch: PostingPatch;
    current: JobPosting;
  } | null>(null);
  const [pendingWithdrawSave, setPendingWithdrawSave] = useState<{
    patch: PostingPatch;
    current: JobPosting;
    inconsistentQuestionCount: number;
  } | null>(null);
  // Validation is async, so two quick clicks can both reach onSubmit before isPending flips.
  const saving = useRef(false);

  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getPosting(postingId, signal),
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const denied = isAccessDenied(query.error);
  useEffect(() => {
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);

  // The same request the capacity panel makes, so the header's slot figures cost nothing extra.
  const capacity = useQuery({
    queryKey: capacityKeys.detail(user.id, postingId),
    queryFn: ({ signal }) => getCapacity(postingId, signal),
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    retry: false,
  });

  // Load real question-bank readiness (grading_ready + coverage) when preparing or fixing a rejected posting.
  const bankQuery = useQuery({
    queryKey: bankKey,
    queryFn: ({ signal }) => getBank(postingId, signal),
    enabled: Boolean(
      query.data &&
      ((query.data.status === "pending" && !query.data.review_submitted) ||
        query.data.status === "rejected") &&
      query.data.core_question_count > 0,
    ),
    staleTime: 15_000,
    retry: false,
  });

  const applySaved = (saved: JobPosting) => {
    cache.setQueryData(key, saved);
    void cache.invalidateQueries({ queryKey: jobPostingKeys.lists(user.id) });
    void cache.invalidateQueries({ queryKey: dashboardKeys.all(user.id) });
    setVersion((value) => value + 1);
  };
  const onStale = (error: unknown) => {
    if (isAccessDenied(error))
      void cache.invalidateQueries({ queryKey: ["auth", "me"] });
    const { code } = apiError(error);
    if (!code || !staleCodes.has(code)) return;
    setNotice(
      t("refreshed", { reason: errorMessage(error, t("changedReason")) }),
    );
    // Remount the form on the fresh posting: the edited values were made against stale locks and
    // would be sent (and refused) again on every save.
    void cache
      .refetchQueries({ queryKey: key })
      .then(() => setVersion((value) => value + 1));
  };

  // Saving posting edits always costs $0 AI: never auto-trigger generateBank on save.
  const save = useMutation({
    mutationFn: async ({
      patch,
      current,
      clearedQuestions,
      goToQuestions = false,
      savedNote,
    }: {
      patch: PostingPatch;
      current: JobPosting;
      clearedQuestions: boolean;
      goToQuestions?: boolean;
      // What happened to the questions, shown under "Changes saved".
      savedNote?: string;
    }) => {
      let saved = current;
      if (Object.keys(patch).length) {
        saved = await updatePosting(postingId, patch);
        cache.setQueryData(key, withoutInputWarnings(saved));
        keepWarnings(saved, patch);
      }
      return { saved, clearedQuestions, goToQuestions, savedNote };
    },
    retry: false,
    onSuccess: ({ saved, clearedQuestions, goToQuestions, savedNote }) => {
      setNotice(null);
      setPendingQuestions(null);
      setPendingInconsistentSave(null);
      setPendingWithdrawSave(null);
      applySaved(withoutInputWarnings(saved));
      if (clearedQuestions) {
        cache.removeQueries({
          queryKey: questionBankKeys.detail(user.id, postingId),
          exact: true,
        });
        gooeyToast.success(t("saved"));
        guard.replaceAfterSave(routes.recruiter.jobPostingQuestions(postingId));
        return;
      }
      void cache.invalidateQueries({ queryKey: bankKey });
      if (savedNote) gooeyToast.success(t("saved"), { description: savedNote });
      else gooeyToast.success(t("saved"));
      if (goToQuestions) {
        guard.replaceAfterSave(routes.recruiter.jobPostingQuestions(postingId));
      }
    },
    onError: (error) => {
      setPendingQuestions(null);
      setPendingInconsistentSave(null);
      setPendingWithdrawSave(null);
      onStale(error);
    },
  });

  const sendForReview = useMutation({
    mutationFn: (rejected: boolean) =>
      rejected ? resubmitPosting(postingId) : submitPosting(postingId),
    retry: false,
    onSuccess: (submitted) => {
      cache.setQueryData(key, withoutInputWarnings(submitted));
      void cache.invalidateQueries({ queryKey: bankKey });
      void cache.invalidateQueries({ queryKey: jobPostingKeys.lists(user.id) });
      void cache.invalidateQueries({ queryKey: dashboardKeys.all(user.id) });
      setReviewOpen(false);
      gooeyToast.success(tQb("submit.toast"));
      guard.replaceAfterSave(routes.recruiter.jobPostings);
    },
    onError: (error) => {
      if (isAccessDenied(error))
        void cache.invalidateQueries({ queryKey: ["auth", "me"] });
      const { code } = apiError(error);
      if (code && submitStaleCodes.has(code)) {
        void cache.invalidateQueries({ queryKey: bankKey });
        void cache.invalidateQueries({ queryKey: key });
      }
    },
  });

  const saveChoice = (
    pending: {
      patch: PostingPatch;
      current: JobPosting;
      impact?: QuestionImpact | null;
    },
    choice: QuestionChoice,
  ) => {
    if (saving.current) return;
    saving.current = true;
    const removed =
      choice === "drop" ? (pending.impact?.outdated_question_ids ?? []) : [];
    save.mutate(
      {
        patch:
          choice === "all"
            ? pending.patch
            : {
                ...pending.patch,
                keep_questions: true,
                ...(removed.length > 0 && { remove_question_ids: removed }),
              },
        current: pending.current,
        clearedQuestions: choice === "all",
        goToQuestions: choice === "drop",
        savedNote:
          choice === "drop"
            ? tImpact("dropped", { count: removed.length })
            : choice === "keep" &&
                pending.impact &&
                isUnaffected(pending.impact)
              ? tImpact("kept", { count: pending.current.core_question_count })
              : undefined,
      },
      {
        onSettled: () => {
          saving.current = false;
        },
      },
    );
  };
  // Questions that still fit are kept without asking. Anything else, no answer from AI included, is the
  // Recruiter's choice: nothing is deleted before it.
  const askAboutQuestions = async (
    patch: PostingPatch,
    current: JobPosting,
    body: DraftBody,
  ) => {
    impactRequest.current?.abort();
    const request = new AbortController();
    impactRequest.current = request;
    setPendingQuestions({ patch, current });
    let impact: QuestionImpact | null = null;
    try {
      impact = await cache.fetchQuery({
        queryKey: jobPostingKeys.questionImpact(
          user.id,
          postingId,
          body,
          locale,
        ),
        queryFn: () =>
          checkQuestionImpact(postingId, body, locale, request.signal),
        staleTime: 5 * 60_000,
        retry: false,
      });
    } catch (error) {
      if (!request.signal.aborted) onStale(error);
    }
    if (request.signal.aborted) return;
    // The dialog stays on "checking" while this saves, so it never shows a choice nobody has to make.
    if (impact && isUnaffected(impact))
      saveChoice({ patch, current, impact }, "keep");
    else setPendingQuestions({ patch, current, impact });
  };

  const guard = useUnsavedChangesGuard(
    dirty && !save.isPending && !sendForReview.isPending,
  );

  const back = {
    href: routes.recruiter.jobPostings,
    label: tp("backToList"),
  };

  if (query.isPending)
    return (
      <section className="mx-auto w-full max-w-5xl space-y-8">
        <PageHeader
          back={back}
          title={<Skeleton className="h-8 w-2/3 rounded-md" />}
        />
        <div role="status" className="space-y-3">
          <Skeleton className="h-12 rounded-md" />
          <Skeleton className="h-64 rounded-xl" />
          <span className="sr-only">{t("loading")}</span>
        </div>
      </section>
    );
  if (query.isError) {
    // 400 is a malformed ID in the URL; retrying cannot help, just like a missing posting.
    const notFound = [400, 404].includes(apiError(query.error).status);
    return (
      <section className="mx-auto w-full max-w-5xl space-y-8">
        <PageHeader back={back} title={t("fallbackTitle")} />
        <ErrorState
          title={
            denied
              ? t("error.deniedTitle")
              : notFound
                ? t("error.notFoundTitle")
                : t("error.failedTitle")
          }
          description={
            denied
              ? t("error.deniedBody")
              : notFound
                ? t("error.notFoundBody")
                : tCommon("messages.tryAgainLater")
          }
        >
          {!denied && !notFound && (
            <Button
              className={cn("mt-4", pillClass)}
              variant="outline"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              {tCommon("actions.tryAgain")}
            </Button>
          )}
        </ErrorState>
      </section>
    );
  }

  const posting = query.data;
  const locks = postingLocks(posting);
  const hasBank = posting.core_question_count > 0;
  const readiness = bankQuery.data
    ? {
        gradingReady: bankQuery.data.grading_ready,
        coverageBlocked: coverageBlocks(bankQuery.data.coverage),
      }
    : undefined;
  const canSubmitFromOverview =
    bankQuery.data !== undefined &&
    ((posting.status === "pending" && !posting.review_submitted) ||
      posting.status === "rejected") &&
    bankQuery.data.questions.length > 0 &&
    bankQuery.data.grading_ready &&
    !coverageBlocks(bankQuery.data.coverage);
  const action = primaryAction(posting, tg, readiness);
  const nextStepText = nextStep(posting, tg, readiness);
  const line = statusLine(posting, fmt, tg, capacity.data);
  const needsFunding =
    posting.status === "open" && posting.interview_slot === null;
  const isLiveFunded =
    posting.status === "open" && posting.interview_slot !== null;
  const saveError =
    save.isError && !staleCodes.has(apiError(save.error).code ?? "")
      ? isAccessDenied(save.error)
        ? t("saveDenied")
        : t("saveFailed", {
            reason: errorMessage(save.error, t("saveFailedReason")),
          })
      : null;
  const reviewSubmitError =
    sendForReview.isError && !isAccessDenied(sendForReview.error)
      ? errorMessage(sendForReview.error, tQb("submit.failed"))
      : null;

  const inReview = posting.status === "pending" && posting.review_submitted;
  const isWithdrawn =
    posting.status === "pending" &&
    !posting.review_submitted &&
    Boolean(posting.review_withdrawn_at);
  const isIntakeClosed = posting.status === "intake_closed";
  const spotlightTone =
    posting.status === "rejected"
      ? "border-rose-500/35 bg-rose-500/[0.06]"
      : inReview
        ? "border-amber-500/35 bg-amber-500/[0.06] dark:border-amber-400/35 dark:bg-amber-500/10"
        : needsFunding
          ? "border-sky-500/40 bg-sky-500/[0.06] dark:border-sky-400/35 dark:bg-sky-500/10"
          : isLiveFunded
            ? "border-emerald-500/35 bg-emerald-500/[0.06] dark:border-emerald-400/30 dark:bg-emerald-500/10"
            : isIntakeClosed
              ? "border-violet-500/35 bg-violet-500/[0.06] dark:border-violet-400/35 dark:bg-violet-500/10"
              : "border-rolecue-brand/35 bg-rolecue-brand/[0.06]";
  const spotlightIconClass =
    posting.status === "rejected"
      ? "bg-rose-500/15 text-rose-600 dark:text-rose-300"
      : inReview
        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
        : needsFunding
          ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
          : isLiveFunded
            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
            : isIntakeClosed
              ? "bg-violet-500/15 text-violet-700 dark:text-violet-300"
              : "bg-rolecue-brand/15 text-rolecue-brand dark:text-sky-300";
  const SpotlightIcon =
    posting.status === "rejected"
      ? AlertTriangle
      : needsFunding
        ? Coins
        : isLiveFunded
          ? CheckCircle2
          : Sparkles;

  return (
    <section className="mx-auto w-full max-w-5xl space-y-6">
      <PageHeader
        back={back}
        title={posting.title}
        meta={
          <>
            <PostingStatus
              status={posting.status}
              questionBankReady={hasBank}
              reviewSubmitted={posting.review_submitted}
              reviewWithdrawnAt={posting.review_withdrawn_at}
              interviewSlot={posting.interview_slot}
            />
            <span>
              {t.rich("created", {
                date: fmt.date(posting.created_at, "calendarDay"),
                time: (chunks) => (
                  <time
                    dateTime={posting.created_at}
                    title={posting.created_at}
                  >
                    {chunks}
                  </time>
                ),
              })}
            </span>
            {posting.interview_slot == null && (
              <span>
                {t("slots")}{" "}
                <span className="font-semibold text-foreground">
                  {t("notFunded")}
                </span>
              </span>
            )}
            {line && (
              <span className="font-medium text-foreground">{line}</span>
            )}
          </>
        }
      />
      <PostingProgress
        posting={{
          ...posting,
          grading_ready: readiness?.gradingReady,
          coverage_blocked: readiness?.coverageBlocked,
        }}
      />
      <PostingTabs
        postingId={posting.id}
        active="overview"
        status={posting.status}
      />

      {(nextStepText || action || inReview) && (
        <div
          className={cn(
            "flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5",
            spotlightTone,
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span
              aria-hidden
              className={cn(
                "inline-flex size-8 shrink-0 items-center justify-center rounded-lg",
                spotlightIconClass,
              )}
            >
              <SpotlightIcon className="size-4" />
            </span>
            {nextStepText && (
              <p className="min-w-0 text-sm leading-snug font-medium text-foreground">
                {nextStepText}
              </p>
            )}
          </div>
          {inReview && (
            <WithdrawSubmission
              postingId={posting.id}
              onWithdrawn={(withdrawn) => {
                cache.setQueryData(key, withoutInputWarnings(withdrawn));
                void cache.invalidateQueries({ queryKey: bankKey });
                void cache.invalidateQueries({
                  queryKey: jobPostingKeys.lists(user.id),
                });
                void cache.invalidateQueries({
                  queryKey: dashboardKeys.all(user.id),
                });
                gooeyToast.success(th("withdrawnToast"));
              }}
              onRefused={() => void cache.invalidateQueries({ queryKey: key })}
            />
          )}
          {canSubmitFromOverview ? (
            <div className="flex flex-col gap-1 sm:items-end">
              <Button
                type="button"
                className={cn(
                  "w-full shrink-0 cursor-pointer disabled:cursor-not-allowed sm:w-auto",
                  pillClass,
                )}
                disabled={dirty || sendForReview.isPending}
                aria-busy={sendForReview.isPending}
                aria-describedby={dirty ? "overview-submit-dirty" : undefined}
                onClick={() => {
                  sendForReview.reset();
                  setReviewOpen(true);
                }}
              >
                {sendForReview.isPending && (
                  <LoaderCircle
                    className="size-4 animate-spin motion-reduce:animate-none"
                    aria-hidden
                  />
                )}
                {posting.status === "rejected"
                  ? tQb("submit.resubmit")
                  : tQb("submit.submit")}
              </Button>
              {dirty && (
                <p
                  id="overview-submit-dirty"
                  className="text-xs text-muted-foreground sm:text-right"
                >
                  {t("saveBeforeSubmit")}
                </p>
              )}
            </div>
          ) : (
            action && (
              <Button
                asChild
                className={cn("w-full shrink-0 sm:w-auto", pillClass)}
              >
                <Link href={action.href}>
                  {action.label}
                  <ArrowRight className="size-4" aria-hidden />
                </Link>
              </Button>
            )
          )}
        </div>
      )}

      {isWithdrawn && (
        <Notice tone="warning" title={th("withdrawnBannerTitle")}>
          <p>{th("withdrawnBannerBody")}</p>
        </Notice>
      )}

      {notice && (
        <Notice role="status" tone="info">
          <p>{notice}</p>
        </Notice>
      )}

      <InputWarningsNotice postingId={posting.id} />

      {posting.status === "rejected" && (
        <Notice
          tone="danger"
          title={t("rejected.title")}
          className="rounded-xl border-destructive/40 bg-destructive/[0.06] p-4 sm:p-5"
        >
          {posting.reject_reason && (
            <blockquote className="mt-1.5 rounded-lg border-l-2 border-destructive bg-background/80 px-3.5 py-2.5 text-sm leading-relaxed font-medium whitespace-pre-line text-foreground [overflow-wrap:anywhere]">
              “{posting.reject_reason}”
            </blockquote>
          )}
          <PolicyRules
            ruleIds={posting.reject_rule_ids ?? []}
            label={t("rejected.rules")}
            className="pt-2"
          />
          <p className="pt-1 text-xs leading-relaxed text-muted-foreground">
            {t.rich("rejected.body", {
              bank: (chunks) => (
                <BankLink postingId={posting.id}>{chunks}</BankLink>
              ),
            })}
          </p>
        </Notice>
      )}

      <CapacityPanel postingId={posting.id} />

      {locks.editable ? (
        <PostingForm
          key={version}
          mode="edit"
          posting={posting}
          defaultValues={postingValues(posting)}
          locks={locks}
          submitting={save.isPending}
          submitError={saveError}
          serverError={save.isError ? save.error : undefined}
          onDirtyChange={setDirty}
          onSubmit={(values, _, requirementsChecked) => {
            const patch = postingPatch(values, posting);
            if (patch.requirements && requirementsChecked)
              patch.requirements_checked = true;
            if (saving.current || Object.keys(patch).length === 0) return;
            const touchesBankInputs = Boolean(
              patch.document_id ||
              patch.seniority_level ||
              patch.requirements ||
              patch.refinement_note !== undefined,
            );
            const touchesRoleAlignment = Boolean(
              touchesBankInputs ||
              patch.title !== undefined ||
              patch.interview_duration !== undefined ||
              patch.target_question_count !== undefined,
            );
            if (
              posting.status === "rejected" &&
              posting.core_question_count > 0 &&
              touchesBankInputs
            ) {
              void askAboutQuestions(patch, posting, draftBody(values));
              return;
            }
            if (posting.status === "pending" && posting.review_submitted) {
              setPendingWithdrawSave({
                patch,
                current: posting,
                inconsistentQuestionCount:
                  posting.core_question_count > 0 && touchesRoleAlignment
                    ? posting.core_question_count
                    : 0,
              });
              return;
            }
            if (posting.core_question_count > 0 && touchesRoleAlignment) {
              setPendingInconsistentSave({ patch, current: posting });
              return;
            }
            saving.current = true;
            save.mutate(
              { patch, current: posting, clearedQuestions: false },
              {
                onSettled: () => {
                  saving.current = false;
                },
              },
            );
          }}
        />
      ) : (
        <ReadOnlyPosting posting={posting} />
      )}

      <WithdrawReviewDialog
        open={pendingWithdrawSave !== null}
        pending={save.isPending}
        inconsistentQuestionCount={
          pendingWithdrawSave?.inconsistentQuestionCount ?? 0
        }
        onCancel={() => setPendingWithdrawSave(null)}
        onConfirm={() => {
          if (!pendingWithdrawSave || saving.current) return;
          saving.current = true;
          save.mutate(
            {
              patch: pendingWithdrawSave.patch,
              current: pendingWithdrawSave.current,
              clearedQuestions: false,
            },
            {
              onSettled: () => {
                saving.current = false;
              },
            },
          );
        }}
      />

      {(posting.status === "pending" || posting.status === "rejected") && (
        <PreFlightReadinessCard jobPostingId={posting.id} />
      )}

      <RecruiterGoalIntelligencePanel jobPostingId={posting.id} />

      {locks.editable && <PostingApplications posting={posting} />}

      <Dialog
        open={pendingInconsistentSave != null}
        onOpenChange={(open) =>
          !open && !save.isPending && setPendingInconsistentSave(null)
        }
      >
        <DialogContent className="p-6 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle
                className="size-5 shrink-0 text-amber-500"
                aria-hidden
              />
              {th("inconsistentModalTitle")}
            </DialogTitle>
            <DialogDescription className="leading-relaxed">
              {th("inconsistentModalBody", {
                count: posting.core_question_count,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              disabled={save.isPending}
              onClick={() => setPendingInconsistentSave(null)}
            >
              {tCommon("actions.cancel")}
            </Button>
            <Button
              variant="outline"
              disabled={save.isPending}
              onClick={() => {
                if (!pendingInconsistentSave || saving.current) return;
                saving.current = true;
                save.mutate(
                  {
                    patch: pendingInconsistentSave.patch,
                    current: pendingInconsistentSave.current,
                    clearedQuestions: false,
                    goToQuestions: false,
                  },
                  {
                    onSettled: () => {
                      saving.current = false;
                    },
                  },
                );
              }}
            >
              {th("inconsistentSaveStay")}
            </Button>
            <Button
              disabled={save.isPending}
              onClick={() => {
                if (!pendingInconsistentSave || saving.current) return;
                saving.current = true;
                save.mutate(
                  {
                    patch: pendingInconsistentSave.patch,
                    current: pendingInconsistentSave.current,
                    clearedQuestions: false,
                    goToQuestions: true,
                  },
                  {
                    onSettled: () => {
                      saving.current = false;
                    },
                  },
                );
              }}
            >
              {th("inconsistentSaveReview")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <QuestionImpactDialog
        open={pendingQuestions !== null}
        postingId={posting.id}
        impact={pendingQuestions?.impact}
        questions={bankQuery.data?.questions ?? []}
        total={posting.core_question_count}
        saving={save.isPending}
        onBack={() => {
          impactRequest.current?.abort();
          setPendingQuestions(null);
        }}
        onSave={(choice) =>
          pendingQuestions && saveChoice(pendingQuestions, choice)
        }
      />

      {reviewOpen && (
        <ReviewSubmissionDialog
          postingId={posting.id}
          posting={posting}
          questionCount={
            bankQuery.data?.questions.length ?? posting.core_question_count
          }
          rejected={posting.status === "rejected"}
          pending={sendForReview.isPending}
          error={reviewSubmitError}
          onCancel={() => setReviewOpen(false)}
          onConfirm={() => sendForReview.mutate(posting.status === "rejected")}
        />
      )}

      <LeaveConfirmDialog
        open={guard.leaving}
        title={tLeave("title")}
        description={tLeave("description")}
        cancelLabel={tLeave("stay")}
        confirmLabel={tLeave("leave")}
        onCancel={guard.stay}
        onConfirm={guard.leave}
      />
    </section>
  );
}

function BankLink({
  postingId,
  children,
}: {
  postingId: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={routes.recruiter.jobPostingQuestions(postingId)}
      className="font-medium underline underline-offset-4"
    >
      {children}
    </Link>
  );
}

function ReadOnlyPosting({ posting }: { posting: JobPosting }) {
  const employmentType = useEmploymentType();
  const placeName = usePlaceName();
  const t = useTranslations("recruiter.postings.detail.readOnly");
  const tp = useTranslations("recruiter.postings");
  const tCommon = useTranslations("common");
  const fmt = useFormatters();
  const [jdExpanded, setJdExpanded] = useState(false);

  const notSet = tCommon("labels.notSet");
  const salaryValue =
    salaryRange(posting, fmt, {
      from: (amount) => t("salaryFrom", { amount }),
      upTo: (amount) => t("salaryUpTo", { amount }),
    }) ?? notSet;

  const requiredReqs = posting.requirements.filter(
    (row) => row.type === "required",
  );
  const preferredReqs = posting.requirements.filter(
    (row) => row.type !== "required",
  );

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      {/* Left Main Column: Role Highlights, Grouped Skill Chips, Collapsible JD */}
      <div className="min-w-0 space-y-5">
        {/* At-a-Glance Role Highlights */}
        <div className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs sm:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              <Briefcase className="size-3.5" aria-hidden />
              {t("seniority")}
            </span>
            <p className="text-sm font-bold text-indigo-700 dark:text-indigo-300">
              {levelLabel(tp, posting.seniority_level)}
            </p>
          </div>

          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              <Clock className="size-3.5" aria-hidden />
              {t("employmentType")}
            </span>
            <p className="text-sm font-semibold text-foreground">
              {posting.employment_type
                ? employmentType(posting.employment_type)
                : notSet}
            </p>
          </div>

          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              <MapPin className="size-3.5" aria-hidden />
              {t("location")}
            </span>
            <p className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
              {placeName(posting.location) ?? notSet}
            </p>
          </div>

          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              <Banknote className="size-3.5" aria-hidden />
              {t("salary")}
            </span>
            <p className="text-sm font-bold text-emerald-700 tabular-nums dark:text-emerald-300 [overflow-wrap:anywhere]">
              {salaryValue}
            </p>
          </div>
        </div>

        {/* Requirements as Scannable Grouped Skill Chips */}
        <section className="space-y-4 rounded-xl border bg-card p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold tracking-tight text-foreground">
              {t("requirements.title")}
            </h2>
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
              {posting.requirements.length}
            </span>
          </div>

          {requiredReqs.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                {tp("priority.required")} ({requiredReqs.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {requiredReqs.map((row) => (
                  <span
                    key={`req-${row.name}-${row.target}`}
                    title={tp(`target.${row.target}`)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-800 dark:border-sky-400/30 dark:bg-sky-400/12 dark:text-sky-200"
                  >
                    {row.name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {preferredReqs.length > 0 && (
            <div className="space-y-2 border-t pt-3.5">
              <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                {tp("priority.preferred")} ({preferredReqs.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {preferredReqs.map((row) => (
                  <span
                    key={`pref-${row.name}-${row.target}`}
                    title={tp(`target.${row.target}`)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground"
                  >
                    {row.name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Job Description — Collapsible Document Card */}
        <section className="space-y-3 rounded-xl border bg-card p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-foreground">
              <FileText className="size-4 text-muted-foreground" aria-hidden />
              {t("jobDescription.title")}
            </h2>
            <div className="flex items-center gap-2">
              {posting.has_document && (
                <JdDocumentLink postingId={posting.id} />
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1 rounded-full px-3 text-xs"
                onClick={() => setJdExpanded((v) => !v)}
              >
                {jdExpanded ? (
                  <>
                    <ChevronUp className="size-3.5" aria-hidden />
                    {t("jobDescription.collapse")}
                  </>
                ) : (
                  <>
                    <ChevronDown className="size-3.5" aria-hidden />
                    {t("jobDescription.expand")}
                  </>
                )}
              </Button>
            </div>
          </div>

          <div className="relative">
            <div
              className={cn(
                "rounded-lg border bg-muted/30 p-4 text-sm leading-relaxed whitespace-pre-wrap text-foreground/90 [overflow-wrap:anywhere]",
                jdExpanded ? "max-h-none" : "max-h-60 overflow-hidden",
              )}
            >
              {posting.raw_text}
            </div>
            {!jdExpanded && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 bottom-0 h-16 rounded-b-lg bg-linear-to-t from-card via-card/80 to-transparent"
              />
            )}
          </div>
        </section>
      </div>

      {/* Right Sticky Sidebar: Applications CTA + AI Interview Configuration */}
      <aside className="space-y-4 lg:sticky lg:top-4">
        <PostingApplications posting={posting} />

        <section className="space-y-3 rounded-xl border bg-card p-4 shadow-xs">
          <h2 className="text-lg font-semibold text-foreground">
            {t("interviewSetup")}
          </h2>

          <dl className="divide-y text-sm">
            <div className="flex items-center justify-between gap-3 py-2.5 first:pt-0">
              <dt className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <Clock className="size-3.5 shrink-0" aria-hidden />
                {t("interviewLength")}
              </dt>
              <dd className="font-semibold text-foreground tabular-nums">
                {posting.interview_duration === null
                  ? notSet
                  : t("minutes", { count: posting.interview_duration })}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <OctagonX className="size-3.5 shrink-0" aria-hidden />
                {t("earlyStop")}
              </dt>
              <dd className="font-semibold text-foreground tabular-nums">
                {posting.early_stop_run === EARLY_STOP_OFF
                  ? t("earlyStopOff")
                  : t("earlyStopRun", {
                      count: posting.early_stop_run ?? DEFAULT_EARLY_STOP_RUN,
                    })}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <Users className="size-3.5 shrink-0" aria-hidden />
                {t("candidatesAllowed")}
              </dt>
              <dd className="font-semibold text-foreground tabular-nums">
                {posting.interview_slot === null
                  ? notSet
                  : fmt.number(posting.interview_slot)}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <Bot className="size-3.5 shrink-0" aria-hidden />
                {t("interviewerModel")}
              </dt>
              <dd className="font-semibold text-foreground">
                {posting.required_avatar?.name ?? notSet}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-3 py-2.5 last:pb-0">
              <dt className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <Mic className="size-3.5 shrink-0" aria-hidden />
                {t("interviewerVoice")}
              </dt>
              <dd className="font-semibold text-foreground">
                {posting.required_voice?.name ?? notSet}
              </dd>
            </div>
          </dl>

          {posting.refinement_note && (
            <div className="rounded-lg border border-border/70 bg-muted/35 p-3 text-xs">
              <p className="font-semibold tracking-wide text-muted-foreground uppercase">
                {t("refinementNote")}
              </p>
              <p className="mt-1 leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">
                {posting.refinement_note}
              </p>
            </div>
          )}
        </section>
      </aside>
    </div>
  );
}
