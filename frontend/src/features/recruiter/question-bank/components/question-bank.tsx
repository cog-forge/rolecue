"use client";
import { ErrorState } from "@/components/ui/error-state";

import { GradingBank } from "./grading-bank";
import { useUnsavedChangesGuard } from "@/lib/hooks/use-unsaved-changes-guard";
import { ConfirmDialog } from "@/features/recruiter/evaluation/components/confirm-dialog";
import { ReviewSubmissionDialog } from "./review-submission-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  BookmarkCheck,
  BookmarkPlus,
  LoaderCircle,
  MessageSquareWarning,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { AiLoader } from "@/components/ui/ai-loader";
import { routes } from "@/config/routes";
import { cn } from "@/lib/utils";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { dashboardKeys } from "@/features/recruiter/dashboard/api/dashboard";
import {
  getPosting,
  jobPostingKeys,
  resubmitPosting,
  submitPosting,
  updatePosting,
} from "@/features/recruiter/job-postings/api/job-postings";
import { QuestionPeek } from "@/features/recruiter/question-bank-v2/components/question-peek";
import { BulkSaveToBankDialog } from "@/features/recruiter/reusable-bank/components/bulk-save-dialog";
import { ImportFromBankDialog } from "@/features/recruiter/reusable-bank/components/import-from-bank-dialog";
import { InputWarningsNotice } from "@/features/recruiter/job-postings/components/input-warnings-notice";
import { Notice } from "@/features/recruiter/job-postings/components/notice";
import { MetricCoverage } from "@/components/feedback/metric-coverage";
import { coverageBlocks } from "@/lib/api/coverage-schema";
import { PageHeader, pillClass } from "@/components/layout/page-header";
import { PostingProgress } from "@/features/recruiter/job-postings/components/posting-progress";
import { PostingTabs } from "@/features/recruiter/job-postings/components/posting-tabs";
import { PostingStatus } from "@/features/recruiter/job-postings/components/posting-status";
import { WeightsSection } from "./weights-section";
import { WithdrawReviewDialog } from "@/features/recruiter/job-postings/components/withdraw-review-dialog";
import {
  addQuestion,
  deleteQuestion,
  generateBank,
  getBank,
  questionBankKeys,
  updateQuestion,
} from "../api/question-bank";
import type { Bank, CoreQuestion } from "../schemas/question-bank-schema";
import { apiError, isAccessDenied } from "../utils/api-error";
import { DeleteQuestionDialog } from "./delete-question-dialog";
import { QuestionEditor } from "./question-editor";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";

// Codes after which the cached bank is stale: the posting left "pending", the bank was filled
// elsewhere, or the posting/question is gone. Refetching shows the server's truth.
const staleCodes = new Set([
  "QUESTION_BANK_NOT_READY",
  "QUESTION_BANK_LOCKED",
  "QUESTION_BANK_EXISTS",
  "QUESTION_BANK_LIMIT_REACHED",
  "GRADING_CONFIG_INCOMPLETE",
  "METRIC_COVERAGE_INCOMPLETE",
  "JOB_POSTING_NOT_FOUND",
  "CORE_QUESTION_NOT_FOUND",
  // The Admin decided the posting meanwhile (for example a reject while this page was open): reload
  // so Submit turns into Resubmit, or the bank becomes read-only.
  "JOB_POSTING_NOT_PENDING",
  "JOB_POSTING_NOT_REJECTED",
  "JOB_POSTING_NOT_EDITABLE",
]);

type BankTranslator = ReturnType<
  typeof useTranslations<"recruiter.questionBank">
>;

export function QuestionBank({ postingId }: { postingId: string }) {
  const t = useTranslations("recruiter.questionBank");
  const th = useTranslations("recruiter.questionBank.hybrid");
  const tp = useTranslations("recruiter.postings");
  const tCommon = useTranslations("common");
  const tCoverage = useTranslations("common.coverage");
  const tDifficulty = useTranslations("recruiter.questionBank.difficulty");
  const tqBank = useTranslations("qbank.postingBank");
  const errorMessage = useApiErrorMessage();
  const user = useSessionUser();
  const cache = useQueryClient();
  const router = useRouter();
  const key = questionBankKeys.detail(user.id, postingId);
  const [gradingDirty, setGradingDirty] = useState(false);
  const [gradingPending, setGradingPending] = useState(false);
  const [editDirty, setEditDirty] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [addDirty, setAddDirty] = useState(false);
  const [showWriteFirst, setShowWriteFirst] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [saveToBankIds, setSaveToBankIds] = useState<string[]>([]);
  const [peekBankId, setPeekBankId] = useState<string | null>(null);
  const [targetDraft, setTargetDraft] = useState<string | null>(null);
  const [targetError, setTargetError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CoreQuestion | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const pageTitle = useRef<HTMLHeadingElement>(null);
  const bankTop = useRef<HTMLElement>(null);

  const guard = useUnsavedChangesGuard(addDirty || editDirty || gradingDirty);

  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getBank(postingId, signal),
    staleTime: 15_000,
    retry: false,
  });
  const serverTargetText =
    query.data?.target_question_count != null
      ? String(query.data.target_question_count)
      : "";
  const displayedTarget = targetDraft ?? serverTargetText;
  // Only names the posting in the way back; the bank works without it.
  const posting = useQuery({
    queryKey: jobPostingKeys.detail(user.id, postingId),
    queryFn: ({ signal }) => getPosting(postingId, signal),
    staleTime: 15_000,
    retry: false,
  });
  const patch = (update: (bank: Bank) => Bank) =>
    cache.setQueryData<Bank>(key, (bank) => {
      if (!bank) return bank;
      const next = update(bank);
      const count = next.questions.filter((q) => q.grading_incomplete).length;
      return {
        ...next,
        grading_incomplete_count: count,
        grading_ready: next.questions.length > 0 && count === 0,
      };
    });
  // Refresh server-computed coverage, difficulty gaps and submission/withdrawal state after any bank
  // mutation. Write responses carry no difficulty gaps (KAN-412), so this runs after every write.
  const refreshCoverage = useCallback(() => {
    const detail = questionBankKeys.detail(user.id, postingId);
    getBank(postingId).then(
      (fresh) =>
        cache.setQueryData<Bank>(detail, (bank) =>
          bank
            ? {
                ...bank,
                coverage: fresh.coverage,
                difficulty_gaps: fresh.difficulty_gaps,
                review_submitted: fresh.review_submitted,
                review_withdrawn_at: fresh.review_withdrawn_at ?? null,
              }
            : bank,
        ),
      () => undefined,
    );
  }, [cache, user.id, postingId]);
  const savedGrading = useCallback(
    (
      questions: Bank["questions"],
      meta?: {
        coverage?: Bank["coverage"];
        review_submitted?: boolean;
        review_withdrawn_at?: string | null;
      },
    ) => {
      cache.setQueryData<Bank>(
        questionBankKeys.detail(user.id, postingId),
        (bank) => {
          if (!bank) return bank;
          const next = bank.questions.map(
            (q) => questions.find((saved) => saved.id === q.id) ?? q,
          );
          const count = next.filter((q) => q.grading_incomplete).length;
          const changed = questions.some(
            (saved) =>
              bank.questions.find((q) => q.id === saved.id)?.revision !==
              saved.revision,
          );
          return {
            ...bank,
            questions: next,
            grading_incomplete_count: count,
            grading_ready: count === 0 && next.length > 0,
            coverage: meta?.coverage ?? bank.coverage,
            review_submitted:
              meta?.review_submitted ??
              (changed ? false : bank.review_submitted),
            review_withdrawn_at:
              meta?.review_withdrawn_at !== undefined
                ? meta.review_withdrawn_at
                : changed && bank.review_submitted
                  ? new Date().toISOString()
                  : bank.review_withdrawn_at,
          };
        },
      );
      void cache.invalidateQueries({
        queryKey: jobPostingKeys.detail(user.id, postingId),
      });
      refreshCoverage();
    },
    [cache, user.id, postingId, refreshCoverage],
  );
  const onStale = (error: unknown) => {
    const { code } = apiError(error);
    if (!code || !staleCodes.has(code)) return false;
    setNotice(errorMessage(error, t("changed")));
    setEditingId(null);
    setEditDirty(false);
    setDeleting(null);
    void cache.invalidateQueries({ queryKey: key });
    return true;
  };

  const refreshPosting = () => {
    void cache.invalidateQueries({
      queryKey: jobPostingKeys.detail(user.id, postingId),
    });
    void cache.invalidateQueries({ queryKey: jobPostingKeys.lists(user.id) });
    void cache.invalidateQueries({ queryKey: dashboardKeys.all(user.id) });
  };
  const sendForReview = useMutation({
    mutationFn: (bank: Bank) =>
      bank.posting_status === "rejected"
        ? resubmitPosting(postingId)
        : submitPosting(postingId),
    retry: false,
    onSuccess: (posting) => {
      patch((bank) => ({
        ...bank,
        posting_status: posting.status,
        review_submitted: posting.review_submitted,
        review_withdrawn_at: posting.review_withdrawn_at ?? null,
      }));
      cache.setQueryData(jobPostingKeys.detail(user.id, postingId), posting);
      void cache.invalidateQueries({ queryKey: jobPostingKeys.lists(user.id) });
      void cache.invalidateQueries({ queryKey: dashboardKeys.all(user.id) });
      setReviewOpen(false);
      gooeyToast.success(t("submit.toast"));
      router.push(routes.recruiter.jobPostings);
    },
    onError: onStale,
  });

  const saveTarget = useMutation({
    mutationFn: (targetCount: number | null) =>
      updatePosting(postingId, { target_question_count: targetCount }),
    retry: false,
    onSuccess: (updated) => {
      patch((bank) => ({
        ...bank,
        target_question_count: updated.target_question_count ?? null,
      }));
      setTargetDraft(null);
      setTargetError(null);
      cache.setQueryData(jobPostingKeys.detail(user.id, postingId), updated);
      void cache.invalidateQueries({ queryKey: jobPostingKeys.lists(user.id) });
      void cache.invalidateQueries({ queryKey: dashboardKeys.all(user.id) });
      gooeyToast.success(th("targetSaved"));
    },
    onError: (err) => {
      gooeyToast.error(errorMessage(err, tCommon("messages.tryAgainLater")));
    },
  });

  // The server writes at most 50 questions per call, so a larger request runs as several calls in a row; each
  // finished call is shown at once, and the button always asks for exactly the number its label states.
  const applyGenerated = (result: Awaited<ReturnType<typeof generateBank>>) => {
    patch((bank) => ({
      ...bank,
      questions: result.questions,
      coverage: result.coverage ?? bank.coverage,
      review_submitted: result.review_submitted ?? bank.review_submitted,
      review_withdrawn_at:
        result.review_withdrawn_at !== undefined
          ? result.review_withdrawn_at
          : bank.review_withdrawn_at,
      editable: true,
    }));
  };
  const generate = useMutation({
    mutationFn: async (count?: number) => {
      let left = count ?? 0;
      let last: Awaited<ReturnType<typeof generateBank>> | null = null;
      do {
        const batch = count == null ? undefined : Math.min(50, left);
        const before = last?.questions.length ?? -1;
        last = await generateBank(postingId, batch);
        applyGenerated(last);
        if (count == null || last.questions.length === before) break;
        left -= batch ?? 0;
      } while (left > 0);
      return last as Awaited<ReturnType<typeof generateBank>>;
    },
    retry: false,
    onSuccess: (result) => {
      refreshCoverage();
      refreshPosting();
      setNotice(null);
      gooeyToast.success(tp("toast.bankGenerated"), {
        description: t("generate.toast", { count: result.questions.length }),
      });
    },
    onError: (err) => {
      refreshPosting();
      onStale(err);
    },
  });
  const add = useMutation({
    mutationFn: (content: string) => addQuestion(postingId, content),
    retry: false,
    onSuccess: (question) => {
      patch((bank) => ({
        ...bank,
        questions: [...bank.questions, question],
        coverage: question.coverage ?? bank.coverage,
        review_submitted: question.review_submitted ?? false,
        review_withdrawn_at:
          question.review_withdrawn_at !== undefined
            ? question.review_withdrawn_at
            : bank.review_submitted
              ? new Date().toISOString()
              : bank.review_withdrawn_at,
      }));
      setAddDirty(false);
      setShowWriteFirst(false);
      refreshPosting();
      refreshCoverage();
    },
    onError: onStale,
  });
  const update = useMutation({
    mutationFn: (input: { id: string; content: string }) =>
      updateQuestion(
        postingId,
        input.id,
        input.content,
        query.data?.questions.find((q) => q.id === input.id)?.revision,
      ),
    retry: false,
    onSuccess: (question) => {
      patch((bank) => ({
        ...bank,
        coverage: question.coverage ?? bank.coverage,
        review_submitted:
          question.review_submitted ??
          (bank.questions.find((q) => q.id === question.id)?.content ===
          question.content
            ? bank.review_submitted
            : false),
        review_withdrawn_at:
          question.review_withdrawn_at !== undefined
            ? question.review_withdrawn_at
            : bank.review_withdrawn_at,
        questions: bank.questions.map((q) =>
          q.id === question.id ? question : q,
        ),
      }));
      setEditingId(null);
      setEditDirty(false);
      refreshPosting();
      refreshCoverage();
    },
    onError: onStale,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteQuestion(postingId, id),
    retry: false,
    onSuccess: (_, id) => {
      const wasSubmitted = Boolean(query.data?.review_submitted);
      // Keep editable true on pending/rejected postings even when the last question is deleted.
      patch((bank) => {
        const questions = bank.questions.filter((q) => q.id !== id);
        return {
          ...bank,
          questions,
          review_submitted: false,
          review_withdrawn_at: wasSubmitted
            ? new Date().toISOString()
            : bank.review_withdrawn_at,
        };
      });
      setDeleting(null);
      refreshPosting();
      refreshCoverage();
      gooeyToast.success(
        t("delete.toast"),
        wasSubmitted ? { description: t("delete.withdrawn") } : undefined,
      );
    },
    onError: onStale,
  });

  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [pendingWithdrawAction, setPendingWithdrawAction] = useState<
    (() => void) | null
  >(null);
  const guardInReview = (action: () => void) => {
    if (
      query.data?.posting_status === "pending" &&
      query.data?.review_submitted
    ) {
      setPendingWithdrawAction(() => action);
      return;
    }
    action();
  };
  const handleBulkDelete = async (ids: string[]) => {
    if (ids.length === 0) return { deletedIds: [], failedIds: [] };
    setBulkDeleting(true);
    const wasSubmitted = Boolean(query.data?.review_submitted);
    const deletedIds: string[] = [];
    const failedIds: string[] = [];
    let lastError: unknown = null;
    try {
      for (const id of ids) {
        try {
          await deleteQuestion(postingId, id);
          deletedIds.push(id);
        } catch (err) {
          failedIds.push(id);
          lastError = err;
        }
      }
      if (deletedIds.length > 0) {
        const deletedSet = new Set(deletedIds);
        patch((bank) => ({
          ...bank,
          questions: bank.questions.filter((q) => !deletedSet.has(q.id)),
          review_submitted: false,
          review_withdrawn_at: wasSubmitted
            ? new Date().toISOString()
            : bank.review_withdrawn_at,
        }));
        refreshPosting();
        refreshCoverage();
      }
      if (failedIds.length > 0 && deletedIds.length > 0) {
        gooeyToast.error(
          tqBank("bulkDeletePartial", {
            deleted: deletedIds.length,
            failed: failedIds.length,
          }),
        );
        return { deletedIds, failedIds };
      }
      if (failedIds.length > 0) {
        gooeyToast.error(
          errorMessage(lastError, t("grading.bulkDeleteFailed")),
        );
        return { deletedIds, failedIds };
      }
      gooeyToast.success(
        t("grading.bulkDeletedToast", { count: deletedIds.length }),
        wasSubmitted ? { description: t("delete.withdrawn") } : undefined,
      );
      return { deletedIds, failedIds };
    } finally {
      setBulkDeleting(false);
    }
  };

  const denied = [query, generate, add, update, remove, sendForReview].some(
    (state) => isAccessDenied(state.error),
  );
  useEffect(() => {
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);

  // Mutation errors that the stale handler didn't take over are shown next to the form they came from.
  const formError = (
    state: { isError: boolean; error: unknown },
    fallback: string,
  ) => {
    if (!state.isError || isAccessDenied(state.error)) return null;
    const { code } = apiError(state.error);
    if (code && staleCodes.has(code)) return null;
    return errorMessage(state.error, fallback);
  };
  const submitError = formError(sendForReview, t("submit.failed"));
  const submit = async (run: () => Promise<unknown>) => {
    try {
      await run();
      return true;
    } catch {
      return false;
    }
  };

  const back = {
    href: routes.recruiter.jobPostings,
    label: tp("backToList"),
  };

  // Why Submit is off, in the order the Recruiter can fix things: nothing to send, then work in
  // progress that would be lost, then saves still running.
  const submitBlock = !query.data
    ? null
    : gradingPending
      ? t("blocked.saving")
      : gradingDirty
        ? t("grading.saveFirst")
        : query.data.questions.length === 0
          ? t("blocked.empty")
          : editingId !== null
            ? t("blocked.editing")
            : addDirty
              ? t("blocked.adding")
              : add.isPending || update.isPending || remove.isPending
                ? t("blocked.saving")
                : generate.isPending
                  ? t("blocked.generating")
                  : !query.data.grading_ready
                    ? t("grading.incomplete", {
                        count:
                          query.data.grading_incomplete_count ??
                          query.data.questions.filter(
                            (q) => q.grading_incomplete,
                          ).length,
                      })
                    : coverageBlocks(query.data.coverage)
                      ? tCoverage("blockedRecruiter")
                      : null;

  return (
    <section ref={bankTop} data-question-bank className="w-full space-y-6">
      {query.isPending ? (
        <>
          <PageHeader back={back} title={t("title")} />
          <div role="status" className="space-y-3">
            <Skeleton className="h-12 rounded-md" />
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-16 rounded-lg" />
            ))}
            <span className="sr-only">{t("loading")}</span>
          </div>
        </>
      ) : denied ? (
        <>
          <PageHeader back={back} title={t("title")} />
          <ErrorState
            title={t("denied.title")}
            description={t("denied.body")}
          ></ErrorState>
        </>
      ) : query.isError ? (
        <>
          <PageHeader back={back} title={t("title")} />
          <ErrorState
            title={
              apiError(query.error).status === 404
                ? t("error.notFoundTitle")
                : t("error.failedTitle")
            }
            description={
              apiError(query.error).status === 404
                ? t("error.notFoundBody")
                : tCommon("messages.tryAgainLater")
            }
          >
            {apiError(query.error).status !== 404 && (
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
        </>
      ) : (
        <>
          <PageHeader
            back={back}
            title={t("title")}
            titleRef={pageTitle}
            meta={
              <>
                <PostingStatus
                  status={query.data.posting_status}
                  questionBankReady={query.data.grading_ready}
                  reviewSubmitted={query.data.review_submitted}
                  interviewSlot={posting.data?.interview_slot}
                />
                <span>{t("hiddenFromCandidates")}</span>
              </>
            }
            description={bankState(query.data, t)}
            actions={
              preparing(query.data) && !query.data.review_submitted ? (
                <div className="flex flex-col gap-1.5 sm:items-end">
                  <Button
                    className={pillClass}
                    disabled={submitBlock !== null || sendForReview.isPending}
                    aria-busy={sendForReview.isPending}
                    aria-describedby={
                      submitBlock ? "submit-block-reason" : undefined
                    }
                    onClick={() => setReviewOpen(true)}
                  >
                    {sendForReview.isPending && (
                      <LoaderCircle
                        className="size-4 animate-spin motion-reduce:animate-none"
                        aria-hidden
                      />
                    )}
                    {sendForReview.isPending
                      ? t("submit.pending")
                      : query.data.posting_status === "rejected"
                        ? t("submit.resubmit")
                        : t("submit.submit")}
                  </Button>
                  {submitBlock && (
                    <p
                      id="submit-block-reason"
                      className="max-w-64 text-xs text-muted-foreground sm:text-right"
                    >
                      {submitBlock}
                    </p>
                  )}
                </div>
              ) : query.data.review_submitted &&
                query.data.posting_status === "pending" ? (
                <span className="inline-flex h-10 items-center gap-2 text-sm font-medium">
                  <span
                    className="t-success-check text-tone-mint"
                    data-state={sendForReview.isSuccess ? "in" : undefined}
                    style={sendForReview.isSuccess ? undefined : { opacity: 1 }}
                    aria-hidden
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="size-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path
                        d="M5 12l4 4L19 6"
                        style={
                          sendForReview.isSuccess
                            ? undefined
                            : { strokeDashoffset: 0 }
                        }
                      />
                    </svg>
                  </span>
                  {t("submit.inQueue")}
                </span>
              ) : null
            }
          />

          {submitError && (
            <p role="alert" className="text-sm text-destructive">
              {submitError}
            </p>
          )}

          <PostingProgress
            postingId={postingId}
            posting={{
              status: query.data.posting_status,
              review_submitted: query.data.review_submitted,
              core_question_count: query.data.questions.length,
              target_question_count:
                query.data.target_question_count ??
                posting.data?.target_question_count ??
                null,
              grading_ready: query.data.grading_ready,
              interview_slot: posting.data?.interview_slot,
            }}
          />
          <PostingTabs
            postingId={postingId}
            active="questions"
            status={query.data.posting_status}
          />
          <MetricCoverage coverage={query.data.coverage} audience="recruiter" />
          <WeightsSection postingId={postingId} />

          {query.data.review_withdrawn_at &&
            !query.data.review_submitted &&
            query.data.posting_status === "pending" && (
              <Notice
                role="status"
                tone="warning"
                title={th("withdrawnBannerTitle")}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <p>{th("withdrawnBannerBody")}</p>
                    {submitBlock && (
                      <p className="text-xs text-muted-foreground">
                        {submitBlock}
                      </p>
                    )}
                  </div>
                  <Button
                    size="sm"
                    className={pillClass}
                    disabled={submitBlock !== null || sendForReview.isPending}
                    onClick={() => setReviewOpen(true)}
                  >
                    {th("withdrawnSubmitAgain")}
                  </Button>
                </div>
              </Notice>
            )}

          {(() => {
            const bank = query.data;
            const current = bank.questions.length;
            const maxSize = bank.max_bank_size ?? 100;
            const target = bank.target_question_count ?? null;
            const effectiveLimit =
              target != null ? Math.min(target, maxSize) : maxSize;
            const effectiveRemaining = Math.max(0, effectiveLimit - current);
            const targetReached = target != null && current >= target;
            const poolFull = effectiveRemaining === 0;
            const neededForTarget =
              target != null && current < target
                ? Math.min(target - current, effectiveRemaining)
                : 0;
            const moreCount = Math.min(5, effectiveRemaining);
            const aiCount =
              neededForTarget > 0
                ? neededForTarget
                : current === 0
                  ? Math.min(bank.generation_size, effectiveRemaining)
                  : moreCount;
            const canGenerate =
              bank.editable && bank.generation_size > 0 && !poolFull;
            const generateLabel = targetReached
              ? th("targetReached")
              : poolFull
                ? th("limitReached")
                : current === 0
                  ? th("generateInitial", { count: aiCount })
                  : target != null
                    ? th("generateRemaining", { count: aiCount })
                    : th("generateMore", { count: aiCount });
            const unsavedReadyIds = bank.questions
              .filter((q) => !q.grading_incomplete && !q.saved_in_bank)
              .map((q) => q.id);

            if (!bank.editable) return null;
            return (
              <div className="space-y-4 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5">
                {/* Actions on the left, the question count on the right: one balanced row. */}
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <TooltipProvider delayDuration={150}>
                    <div className="flex flex-wrap items-center gap-2">
                      {bank.editable && (
                        <>
                          {poolFull && target != null ? (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="inline-flex">
                                  <Button
                                    type="button"
                                    className={pillClass}
                                    disabled={poolFull || generate.isPending}
                                    onClick={() => setImportOpen(true)}
                                  >
                                    <BookOpen
                                      className="mr-1.5 size-4"
                                      aria-hidden
                                    />
                                    {th("addFromBank")}
                                  </Button>
                                </span>
                              </TooltipTrigger>
                              <TooltipContent>
                                {th(
                                  current > target
                                    ? "overTargetHint"
                                    : "targetReachedHint",
                                  {
                                    current,
                                    target,
                                  },
                                )}
                              </TooltipContent>
                            </Tooltip>
                          ) : (
                            <Button
                              type="button"
                              className={pillClass}
                              disabled={poolFull || generate.isPending}
                              onClick={() =>
                                guardInReview(() => setImportOpen(true))
                              }
                            >
                              <BookOpen className="mr-1.5 size-4" aria-hidden />
                              {th("addFromBank")}
                            </Button>
                          )}

                          {bank.generation_size > 0 &&
                            (poolFull && target != null ? (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="inline-flex">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      className={pillClass}
                                      disabled={
                                        !canGenerate || generate.isPending
                                      }
                                      aria-busy={generate.isPending}
                                      onClick={() => generate.mutate(aiCount)}
                                    >
                                      <Sparkles
                                        className="mr-1.5 size-4"
                                        aria-hidden
                                      />
                                      {generateLabel}
                                    </Button>
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>
                                  {th(
                                    current > target
                                      ? "overTargetHint"
                                      : "targetReachedHint",
                                    {
                                      current,
                                      target,
                                    },
                                  )}
                                </TooltipContent>
                              </Tooltip>
                            ) : (
                              <Button
                                type="button"
                                variant={
                                  !poolFull &&
                                  (neededForTarget > 0 || current === 0)
                                    ? "default"
                                    : "outline"
                                }
                                className={pillClass}
                                disabled={!canGenerate || generate.isPending}
                                aria-busy={generate.isPending}
                                onClick={() =>
                                  guardInReview(() => generate.mutate(aiCount))
                                }
                              >
                                {generate.isPending ? (
                                  <LoaderCircle
                                    className="mr-1.5 size-4 animate-spin"
                                    aria-hidden
                                  />
                                ) : (
                                  <Sparkles
                                    className="mr-1.5 size-4"
                                    aria-hidden
                                  />
                                )}
                                {generateLabel}
                              </Button>
                            ))}

                          {current === 0 && (
                            <Button
                              type="button"
                              variant="outline"
                              className={pillClass}
                              disabled={poolFull || generate.isPending}
                              onClick={() => setShowWriteFirst((v) => !v)}
                            >
                              <Plus className="mr-1.5 size-4" aria-hidden />
                              {th("writeQuestion")}
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </TooltipProvider>
                  {bank.editable && (
                    <form
                      className="ml-auto flex flex-col items-end gap-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = displayedTarget.trim();
                        if (!trimmed) {
                          setTargetError(null);
                          guardInReview(() => saveTarget.mutate(null));
                          return;
                        }
                        if (!/^\d+$/.test(trimmed)) {
                          setTargetError(th("targetInvalid"));
                          return;
                        }
                        const parsed = Number(trimmed);
                        if (
                          !Number.isInteger(parsed) ||
                          parsed < 1 ||
                          parsed > 100
                        ) {
                          setTargetError(th("targetInvalid"));
                          return;
                        }
                        if (parsed < current) {
                          setTargetError(th("targetBelowCurrent", { current }));
                          return;
                        }
                        setTargetError(null);
                        guardInReview(() => saveTarget.mutate(parsed));
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <label
                          htmlFor="pool-target-inline"
                          className="text-xs font-medium text-muted-foreground"
                        >
                          {th("targetLabel")}
                        </label>
                        <Input
                          id="pool-target-inline"
                          inputMode="numeric"
                          value={displayedTarget}
                          placeholder="1–100"
                          aria-invalid={targetError ? true : undefined}
                          className="h-8 w-20 text-xs tabular-nums"
                          disabled={saveTarget.isPending}
                          onChange={(e) => {
                            setTargetDraft(e.target.value);
                            if (targetError) setTargetError(null);
                          }}
                        />
                        <Button
                          type="submit"
                          size="sm"
                          variant="outline"
                          disabled={
                            saveTarget.isPending ||
                            displayedTarget.trim() === serverTargetText
                          }
                        >
                          {th("saveTarget")}
                        </Button>
                      </div>
                      {targetError && (
                        <p role="alert" className="text-xs text-destructive">
                          {targetError}
                        </p>
                      )}
                    </form>
                  )}
                </div>

                {bank.editable && targetReached && target != null && (
                  <p className="text-xs font-medium text-tone-mint">
                    {th(
                      current > target ? "overTargetHint" : "targetReachedHint",
                      {
                        current,
                        target,
                      },
                    )}
                  </p>
                )}
                {bank.editable && bank.generation_size === 0 && (
                  <p className="text-xs text-muted-foreground">
                    {t("empty.unavailable")}
                  </p>
                )}
                {generate.isPending && (
                  <AiLoader stage="generating" variant="compact" />
                )}
                {formError(generate, t("generate.failed")) && (
                  <p role="alert" className="text-sm text-destructive">
                    {formError(generate, t("generate.failed"))}
                  </p>
                )}
              </div>
            );
          })()}
          {reviewOpen && (
            <ReviewSubmissionDialog
              postingId={postingId}
              posting={posting.data ?? null}
              questionCount={query.data.questions.length}
              targetCount={query.data.target_question_count ?? null}
              rejected={query.data.posting_status === "rejected"}
              pending={sendForReview.isPending}
              error={submitError}
              onCancel={() => setReviewOpen(false)}
              onConfirm={() => sendForReview.mutate(query.data)}
            />
          )}

          {notice && (
            <Notice role="alert" tone="danger">
              <p>{notice}</p>
            </Notice>
          )}

          <InputWarningsNotice postingId={postingId} />

          {(() => {
            const unsavedReadyIds = query.data.questions
              .filter((q) => !q.grading_incomplete && !q.saved_in_bank)
              .map((q) => q.id);
            return (
              <section
                aria-labelledby="questions-heading"
                className="space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2
                    id="questions-heading"
                    className="text-xl leading-tight font-bold"
                  >
                    {t("list.title")}
                  </h2>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm text-muted-foreground tabular-nums">
                      {t("list.count", { count: query.data.questions.length })}
                    </span>
                    <TooltipProvider delayDuration={150}>
                      {unsavedReadyIds.length > 0 &&
                        (query.data.questions.length >
                        unsavedReadyIds.length ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="default"
                                size="sm"
                                className="gap-0 font-semibold"
                                onClick={() =>
                                  setSaveToBankIds(unsavedReadyIds)
                                }
                              >
                                <BookmarkPlus
                                  className="mr-1.5 size-4"
                                  aria-hidden
                                />
                                {th("saveUnsavedToBank", {
                                  count: unsavedReadyIds.length,
                                })}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              {th("saveUnsavedToBankTitle", {
                                already:
                                  query.data.questions.length -
                                  unsavedReadyIds.length,
                                total: query.data.questions.length,
                              })}
                            </TooltipContent>
                          </Tooltip>
                        ) : (
                          <Button
                            type="button"
                            variant="default"
                            size="sm"
                            className="gap-0 font-semibold"
                            onClick={() => setSaveToBankIds(unsavedReadyIds)}
                          >
                            <BookmarkPlus
                              className="mr-1.5 size-4"
                              aria-hidden
                            />
                            {th("saveUnsavedToBank", {
                              count: unsavedReadyIds.length,
                            })}
                          </Button>
                        ))}
                      {query.data.questions.length > 0 &&
                        unsavedReadyIds.length === 0 &&
                        query.data.questions.every((q) => q.saved_in_bank) && (
                          <Badge
                            variant="outline"
                            className="gap-1.5 border-tone-mint/25 bg-tone-mint-soft px-3 py-1 text-xs font-medium text-tone-mint"
                          >
                            <BookmarkCheck className="size-3.5" aria-hidden />
                            {t("allSavedInBank", {
                              count: query.data.questions.length,
                            })}
                          </Badge>
                        )}
                    </TooltipProvider>
                  </div>
                </div>
                {query.data.questions.length === 0 ? (
                  <div className="space-y-4">
                    {showWriteFirst && query.data.editable ? (
                      <div className="rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5">
                        <QuestionEditor
                          onDirtyChange={setAddDirty}
                          id="add-first-question"
                          label={th("writeQuestion")}
                          initial=""
                          maxLength={query.data.max_question_length}
                          pending={add.isPending}
                          error={formError(add, t("add.failed"))}
                          serverError={add.isError ? add.error : undefined}
                          submitLabel={t("edit.save")}
                          pendingLabel={tCommon("actions.saving")}
                          onCancel={() => {
                            setShowWriteFirst(false);
                            setAddDirty(false);
                          }}
                          onSubmit={(content) =>
                            submit(() => add.mutateAsync(content))
                          }
                        />
                      </div>
                    ) : (
                      <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                        {t("empty.none")}
                      </p>
                    )}
                  </div>
                ) : (
                  <GradingBank
                    bank={query.data}
                    adding={add.isPending}
                    addDisabled={
                      query.data.target_question_count != null
                        ? query.data.questions.length >=
                          Math.min(
                            query.data.target_question_count,
                            query.data.max_bank_size ?? 100,
                          )
                        : query.data.questions.length >=
                          (query.data.max_bank_size ?? 100)
                    }
                    addError={
                      add.isError
                        ? errorMessage(add.error, t("add.failed"))
                        : null
                    }
                    addServerError={add.isError ? add.error : undefined}
                    newQuestionDirty={addDirty}
                    onNewQuestionDirtyChange={setAddDirty}
                    onAddQuestion={async (content) => {
                      try {
                        return await add.mutateAsync(content);
                      } catch {
                        return null;
                      }
                    }}
                    postingId={postingId}
                    onSaved={savedGrading}
                    onDirtyChange={setGradingDirty}
                    onPendingChange={setGradingPending}
                    onBulkDelete={handleBulkDelete}
                    bulkDeleting={bulkDeleting}
                    disabled={
                      add.isPending ||
                      update.isPending ||
                      remove.isPending ||
                      bulkDeleting ||
                      editDirty ||
                      addDirty
                    }
                    renderFooterMeta={(question) => (
                      <>
                        <Badge
                          variant="outline"
                          className="text-xs font-medium"
                        >
                          {tDifficulty("badge", {
                            level: tDifficulty(question.difficulty),
                          })}
                        </Badge>
                        {question.saved_in_bank &&
                          (question.source_bank_question_id ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPeekBankId(question.source_bank_question_id)
                              }
                              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-tone-mint/25 bg-tone-mint-soft px-2.5 py-0.5 text-xs font-medium text-tone-mint transition-colors hover:bg-tone-mint-soft focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                              <BookmarkCheck className="size-3" aria-hidden />
                              {th("savedInBankBadge")}
                            </button>
                          ) : (
                            <Badge
                              variant="outline"
                              className="gap-1 border-tone-mint/25 bg-tone-mint-soft text-xs font-medium text-tone-mint"
                            >
                              <BookmarkCheck className="size-3" aria-hidden />
                              {th("savedInBankBadge")}
                            </Badge>
                          ))}
                        {!question.grading_incomplete &&
                          !question.saved_in_bank && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 rounded-full border-brand-primary/60 bg-brand-primary/15 px-3 text-xs font-semibold text-brand-primary-ink shadow-sm hover:bg-brand-primary hover:text-brand-primary-foreground "
                              onClick={() => setSaveToBankIds([question.id])}
                            >
                              <BookmarkPlus
                                className="mr-1 size-3.5"
                                aria-hidden
                              />
                              {th("saveToBank")}
                            </Button>
                          )}
                      </>
                    )}
                    renderQuestion={(question, index) => (
                      <div
                        className={cn(
                          "min-w-0",
                          editingId === question.id && "bg-muted/40",
                        )}
                      >
                        {editingId === question.id ? (
                          <QuestionEditor
                            onDirtyChange={setEditDirty}
                            id={`edit-${question.id}`}
                            label={t("list.editLabel", { number: index + 1 })}
                            initial={question.content}
                            maxLength={query.data.max_question_length}
                            pending={update.isPending}
                            error={formError(update, t("edit.failed"))}
                            serverError={
                              update.isError ? update.error : undefined
                            }
                            submitLabel={t("edit.save")}
                            pendingLabel={tCommon("actions.saving")}
                            onCancel={() => {
                              update.reset();
                              setEditingId(null);
                              setEditDirty(false);
                            }}
                            onSubmit={(content) =>
                              submit(() =>
                                update.mutateAsync({
                                  id: question.id,
                                  content,
                                }),
                              )
                            }
                          />
                        ) : (
                          <>
                            <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-x-2.5">
                              <span className="pt-0.5 text-right text-sm font-medium text-muted-foreground tabular-nums">
                                {index + 1}.
                              </span>
                              <p className="text-[15px] leading-snug font-medium whitespace-pre-line text-foreground [overflow-wrap:anywhere]">
                                {question.content}
                              </p>
                              {query.data.editable && (
                                <div className="-my-1 flex shrink-0 items-center gap-0.5">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 rounded-full text-rolecue-brand hover:bg-rolecue-brand/10 hover:text-rolecue-brand"
                                    aria-label={t("list.editLabel", {
                                      number: index + 1,
                                    })}
                                    disabled={
                                      editingId !== null ||
                                      gradingDirty ||
                                      gradingPending
                                    }
                                    onClick={() => {
                                      update.reset();
                                      setEditingId(question.id);
                                    }}
                                  >
                                    <Pencil className="size-3.5" aria-hidden />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 rounded-full text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
                                    disabled={
                                      gradingDirty ||
                                      gradingPending ||
                                      editingId !== null ||
                                      addDirty
                                    }
                                    aria-label={t("list.deleteLabel", {
                                      number: index + 1,
                                    })}
                                    onClick={() => {
                                      remove.reset();
                                      setDeleting(question);
                                    }}
                                  >
                                    <Trash2 className="size-3.5" aria-hidden />
                                  </Button>
                                </div>
                              )}
                            </div>
                            {question.admin_comment?.trim() && (
                              <div className="mt-2 ml-8 flex items-start gap-2 rounded-lg border border-tone-sun/25 bg-tone-sun-soft px-3 py-2 text-xs leading-relaxed text-tone-sun">
                                <MessageSquareWarning
                                  className="mt-0.5 size-3.5 shrink-0 text-tone-sun"
                                  aria-hidden
                                />
                                <div className="min-w-0">
                                  <span className="font-semibold">
                                    {th("adminCommentLabel")}:{" "}
                                  </span>
                                  <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                                    {question.admin_comment}
                                  </span>
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  />
                )}
              </section>
            );
          })()}

          <DeleteQuestionDialog
            question={deleting}
            pending={remove.isPending}
            error={formError(remove, t("delete.failed"))}
            onCancel={() => setDeleting(null)}
            onConfirm={() => deleting && remove.mutate(deleting.id)}
          />

          <ImportFromBankDialog
            open={importOpen}
            userId={user.id}
            postingId={postingId}
            postingLevelId={query.data.level_id ?? null}
            existingQuestions={query.data.questions}
            missingMetricIds={(query.data.coverage?.missing_metrics ?? []).map(
              (m) => m.id,
            )}
            maxBankSize={
              query.data.target_question_count != null
                ? Math.min(
                    query.data.target_question_count,
                    query.data.max_bank_size ?? 100,
                  )
                : (query.data.max_bank_size ?? 100)
            }
            onImported={(res) => {
              patch((bank) => ({
                ...bank,
                questions: res.questions,
                coverage: res.coverage ?? bank.coverage,
                review_submitted: res.review_submitted,
                review_withdrawn_at: res.review_withdrawn_at ?? null,
              }));
              refreshCoverage();
            }}
            onClose={() => setImportOpen(false)}
          />

          <QuestionPeek
            questionRef={peekBankId}
            onClose={() => setPeekBankId(null)}
          />
          <BulkSaveToBankDialog
            open={saveToBankIds.length > 0}
            userId={user.id}
            postingId={postingId}
            coreQuestionIds={saveToBankIds}
            onClose={() => setSaveToBankIds([])}
          />
        </>
      )}
      <WithdrawReviewDialog
        open={pendingWithdrawAction !== null}
        onCancel={() => setPendingWithdrawAction(null)}
        onConfirm={() => {
          const action = pendingWithdrawAction;
          setPendingWithdrawAction(null);
          action?.();
        }}
      />
      <ConfirmDialog
        open={guard.leaving}
        title={t("grading.leaveTitle")}
        description={t("grading.leaveHint")}
        cancelLabel={t("grading.stay")}
        confirmLabel={t("grading.leave")}
        onCancel={guard.stay}
        onConfirm={guard.leave}
      />
    </section>
  );
}

// The sentence under the title: what the bank's state lets the Recruiter do next.
function bankState(bank: Bank, t: BankTranslator) {
  switch (bank.posting_status) {
    case "open":
      return t("state.readOnlyApproved");
    case "intake_closed":
      return t("state.readOnlyIntakeClosed");
    case "closed":
      return t("state.readOnlyClosed");
    case "pending":
    case "rejected":
      break;
  }
  if (bank.review_submitted) return t("state.submitted");
  return bank.questions.length > 0
    ? t("state.review")
    : t("state.needsQuestion");
}

// Questions change, and the posting is submitted, while it is prepared: pending or rejected.
function preparing(bank: Bank) {
  return (
    bank.posting_status === "pending" || bank.posting_status === "rejected"
  );
}
