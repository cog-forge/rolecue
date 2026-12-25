"use client";
import { ErrorState } from "@/components/ui/error-state";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  CircleAlert,
  CircleHelp,
  LoaderCircle,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ConfirmDialog } from "@/features/recruiter/evaluation/components/confirm-dialog";
import {
  getRubric,
  listActiveRubrics,
  rubricKeys,
} from "@/features/rubrics/api/rubrics";
import { RubricPicker } from "@/features/rubrics/components/rubric-picker";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { cn } from "@/lib/utils";
import type { Bank, BankQuestion } from "../schemas/question-bank-schema";
import { applyRubric, questionBankKeys } from "../api/question-bank";
import { GradingEditor } from "./grading-editor";
import { QuestionEditor } from "./question-editor";

type Workspace =
  | { kind: "new" }
  | { kind: "grading"; question: BankQuestion }
  | { kind: "bulk" };
const ignoreDirty = () => {};

export function GradingBank({
  bank,
  postingId,
  renderQuestion,
  onSaved,
  onDirtyChange,
  onPendingChange,
  disabled,
  onAddQuestion,
  adding = false,
  addDisabled = false,
  addError = null,
  addServerError,
  newQuestionDirty = false,
  onNewQuestionDirtyChange = ignoreDirty,
  onBulkDelete,
  bulkDeleting = false,
  renderFooterMeta,
}: {
  bank: Bank;
  postingId: string;
  renderQuestion: (question: BankQuestion, index: number) => ReactNode;
  renderFooterMeta?: (question: BankQuestion) => ReactNode;
  onSaved: (
    questions: BankQuestion[],
    meta?: {
      coverage?: Bank["coverage"];
      review_submitted?: boolean;
      review_withdrawn_at?: string | null;
    },
  ) => void;
  onDirtyChange: (dirty: boolean) => void;
  onPendingChange: (pending: boolean) => void;
  disabled: boolean;
  onAddQuestion?: (content: string) => Promise<BankQuestion | null>;
  adding?: boolean;
  addDisabled?: boolean;
  addError?: string | null;
  addServerError?: unknown;
  newQuestionDirty?: boolean;
  onNewQuestionDirtyChange?: (dirty: boolean) => void;
  onBulkDelete?: (
    ids: string[],
  ) => Promise<boolean | { deletedIds: string[]; failedIds: string[] }>;
  bulkDeleting?: boolean;
}) {
  const t = useTranslations("recruiter.questionBank.grading");
  const bankT = useTranslations("recruiter.questionBank");
  const common = useTranslations("common");
  const user = useSessionUser();
  const queryClient = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [reloadingBank, setReloadingBank] = useState(false);
  const catalog = useQuery({
    queryKey: rubricKeys.active(user.id),
    queryFn: ({ signal }) => listActiveRubrics(signal),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [rubricId, setRubricId] = useState("");
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [applied, setApplied] = useState<BankQuestion[] | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const revealAfterClose = useRef<string | null>(null);
  const lastTrigger = useRef<HTMLElement | null>(null);
  const [showAllIssues, setShowAllIssues] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const hasDirty = Object.values(dirty).some(Boolean);
  const hasPending = Object.values(pending).some(Boolean);
  const markDirty = useCallback(
    (id: string, value: boolean) =>
      setDirty((previous) =>
        previous[id] === value ? previous : { ...previous, [id]: value },
      ),
    [],
  );
  const markPending = useCallback(
    (id: string, value: boolean) =>
      setPending((previous) =>
        previous[id] === value ? previous : { ...previous, [id]: value },
      ),
    [],
  );
  const bulk = useMutation({
    mutationFn: () =>
      applyRubric(postingId, {
        rubric_id: rubricId,
        question_ids: selected,
        previous_revisions: Object.fromEntries(
          bank.questions
            .filter((q) => selected.includes(q.id))
            .map((q) => [q.id, q.revision]),
        ),
      }),
    onSuccess: (result) => {
      setSelected([]);
      setApplied(result.questions);
      onSaved(result.questions, {
        coverage: result.coverage,
        review_submitted: result.review_submitted,
        review_withdrawn_at: result.review_withdrawn_at,
      });
    },
  });
  useEffect(() => onDirtyChange(hasDirty), [hasDirty, onDirtyChange]);
  useEffect(
    () => onPendingChange(hasPending || bulk.isPending),
    [hasPending, bulk.isPending, onPendingChange],
  );
  // Closing the popup leaves the page where it is. Only "view in rubric group" scrolls to the question.
  const closeWorkspace = (reveal = false) => {
    const id =
      workspace?.kind === "grading" ? workspace.question.id : applied?.[0]?.id;
    revealAfterClose.current = reveal ? (id ?? null) : null;
    setWorkspace(null);
    setDiscardOpen(false);
    onNewQuestionDirtyChange(false);
  };
  const requestClose = () => {
    if (adding || hasPending || bulk.isPending) return;
    if (hasDirty || newQuestionDirty) setDiscardOpen(true);
    else closeWorkspace();
  };
  const incomplete = bank.questions.filter((q) => q.grading_incomplete);
  const ISSUE_PREVIEW = 4;
  const GROUP_PREVIEW = 20;
  const shownIssues = showAllIssues
    ? incomplete
    : incomplete.slice(0, ISSUE_PREVIEW);
  const unassigned = incomplete
    .filter((q) => !q.rubric_id)
    .slice(0, bank.max_bulk_questions);
  const groups = new Map<string, BankQuestion[]>();
  if (bank.questions.some((q) => !q.rubric_id)) groups.set("", []);
  for (const question of bank.questions) {
    const id = question.rubric_id ?? "";
    groups.set(id, [...(groups.get(id) ?? []), question]);
  }
  const toggle = (id: string, checked: boolean) =>
    setSelected((previous) =>
      checked
        ? [...new Set([...previous, id])]
        : previous.filter((value) => value !== id),
    );
  const selectedQuestion =
    workspace?.kind === "grading" ? workspace.question : null;
  const number = selectedQuestion
    ? Math.max(
        1,
        bank.questions.findIndex((q) => q.id === selectedQuestion.id) + 1,
      )
    : 0;

  return (
    <div className="space-y-5">
      {incomplete.length > 0 && (
        <div
          className="overflow-hidden rounded-xl border border-amber-500/30 bg-amber-500/[0.04]"
          aria-labelledby="grading-readiness"
        >
          <div className="flex items-center gap-2.5 px-4 py-3">
            <CircleAlert
              className="size-4 shrink-0 text-amber-600 dark:text-amber-300"
              aria-hidden
            />
            <h3
              id="grading-readiness"
              className="text-sm font-semibold text-amber-900 dark:text-amber-200"
            >
              {t("incomplete", { count: incomplete.length })}
            </h3>
            {bank.editable && unassigned.length > 1 && (
              <Button
                size="sm"
                variant="outline"
                className="ml-auto h-8 rounded-full border-amber-500/40 text-xs"
                disabled={disabled || hasPending || hasDirty || bulk.isPending}
                onClick={() => {
                  setSelected(unassigned.map((q) => q.id));
                  setApplied(null);
                  bulk.reset();
                  setWorkspace({ kind: "bulk" });
                }}
              >
                {t("chooseForAll", { count: unassigned.length })}
              </Button>
            )}
          </div>
          <ul className="grid gap-1 border-t border-amber-500/20 px-4 py-2.5 sm:grid-cols-2">
            {shownIssues.map((q) => (
              <li key={q.id}>
                <a
                  onClick={(event) => {
                    const group = q.rubric_id ?? "";
                    if (!expandedGroups.has(group)) {
                      event.preventDefault();
                      setExpandedGroups((previous) =>
                        new Set(previous).add(group),
                      );
                      requestAnimationFrame(() =>
                        document
                          .getElementById(`question-${q.id}`)
                          ?.scrollIntoView?.({ block: "center" }),
                      );
                    }
                  }}
                  className="inline-flex min-h-9 items-center gap-2 rounded-lg px-2 text-xs text-amber-800 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring dark:text-amber-300"
                  href={`#question-${q.id}`}
                >
                  <CircleAlert className="size-3.5 shrink-0" aria-hidden />
                  <span>
                    {t("questionIssue", {
                      number: bank.questions.indexOf(q) + 1,
                    })}
                    :{" "}
                    {q.grading_issues
                      .map((issue) => t(`issues.${issue}`))
                      .join(" · ")}
                  </span>
                </a>
              </li>
            ))}
          </ul>
          {incomplete.length > ISSUE_PREVIEW && (
            <div className="border-t border-amber-500/20 px-4 py-1.5">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-xs text-amber-900 dark:text-amber-200"
                aria-expanded={showAllIssues}
                onClick={() => setShowAllIssues(!showAllIssues)}
              >
                {showAllIssues
                  ? t("showFewer")
                  : t("showAll", { count: incomplete.length })}
              </Button>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <p className="max-w-[65ch] text-sm leading-relaxed text-muted-foreground">
          {t("bankHint")}
        </p>
        {bank.editable && onAddQuestion && (
          <Button
            variant="outline"
            className="min-h-11 rounded-full px-5"
            disabled={disabled || hasPending || addDisabled}
            onClick={() => {
              setApplied(null);
              setWorkspace({ kind: "new" });
            }}
          >
            <Plus className="size-4" aria-hidden />
            {bankT("add.label")}
          </Button>
        )}
      </div>
      {bank.editable && selected.length > 0 && (
        <div
          className="sticky top-header-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rolecue-brand/25 bg-card px-4 py-3 shadow-md"
          aria-label={t("selectionActions")}
        >
          <p
            role="status"
            className="text-sm font-semibold text-rolecue-brand tabular-nums"
          >
            {t("selected", { count: selected.length })}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              className="h-9 rounded-full px-3"
              aria-label={t("clearSelection")}
              disabled={bulk.isPending || bulkDeleting}
              onClick={() => setSelected([])}
            >
              <X className="size-4" aria-hidden />
              {t("clearSelection")}
            </Button>
            {onBulkDelete && (
              <Button
                variant="destructive"
                className="h-9 rounded-full px-3.5"
                disabled={
                  disabled ||
                  hasPending ||
                  hasDirty ||
                  bulk.isPending ||
                  bulkDeleting
                }
                onClick={() => setConfirmBulkDelete(true)}
              >
                <Trash2 className="size-4" aria-hidden />
                {t("deleteSelected")}
              </Button>
            )}
            <Button
              className="h-9 rounded-full px-3.5"
              disabled={
                selected.length > bank.max_bulk_questions ||
                disabled ||
                hasPending ||
                hasDirty ||
                bulk.isPending ||
                bulkDeleting
              }
              onClick={() => {
                setApplied(null);
                bulk.reset();
                setWorkspace({ kind: "bulk" });
              }}
            >
              {t("changeSelectedRubric")}
              <ArrowRight className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
      )}
      <Dialog
        open={confirmBulkDelete}
        onOpenChange={(open) => {
          if (!bulkDeleting) setConfirmBulkDelete(open);
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="gap-6 rounded-2xl p-7 sm:max-w-sm"
        >
          <DialogHeader className="items-center gap-4 text-center">
            <div className="flex size-14 items-center justify-center rounded-full bg-destructive/12 text-destructive ring-1 ring-destructive/25">
              <Trash2 className="size-6" aria-hidden />
            </div>
            <div className="space-y-2">
              <DialogTitle className="text-lg leading-snug font-semibold">
                {t("bulkDeleteTitle", { count: selected.length })}
              </DialogTitle>
              <DialogDescription className="text-sm leading-relaxed">
                {t("bulkDeleteDescription")}
              </DialogDescription>
            </div>
          </DialogHeader>
          <DialogFooter className="mx-0 mb-0 grid grid-cols-2 gap-3 border-0 bg-transparent p-0">
            <Button
              type="button"
              variant="outline"
              disabled={bulkDeleting}
              className="h-11 w-full rounded-full"
              onClick={() => setConfirmBulkDelete(false)}
            >
              {common("actions.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={bulkDeleting}
              className="h-11 w-full rounded-full"
              onClick={async () => {
                if (!onBulkDelete) return;
                const result = await onBulkDelete(selected);
                if (typeof result === "boolean") {
                  if (result) {
                    setSelected([]);
                    setConfirmBulkDelete(false);
                  }
                } else {
                  setSelected(result.failedIds);
                  setConfirmBulkDelete(false);
                }
              }}
            >
              {bulkDeleting
                ? t("bulkDeleting")
                : t("bulkDeleteConfirm", { count: selected.length })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {catalog.isError && (
        <ErrorState
          description={errorMessage(catalog.error, t("rubricsFailed"))}
          onRetry={() => void catalog.refetch()}
          retryLabel={common("actions.tryAgain")}
        ></ErrorState>
      )}

      {[...groups].map(([id, questions]) => {
        const rubric = catalog.data?.find((r) => r.id === id);
        return (
          <section
            key={id}
            className="overflow-hidden rounded-2xl border bg-card"
            aria-labelledby={`rubric-group-${id || "none"}`}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2.5 sm:px-5">
              <span
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-lg",
                  id
                    ? "bg-rolecue-brand/10 text-rolecue-brand"
                    : "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
                )}
              >
                <BookOpen className="size-4" aria-hidden />
              </span>
              <h3
                id={`rubric-group-${id || "none"}`}
                className="min-w-0 flex-1 text-base font-semibold tracking-tight wrap-anywhere"
              >
                {id ? (
                  <RubricGroupName
                    id={id}
                    name={rubric?.name}
                    load={catalog.isSuccess && !rubric}
                    fallback={t(
                      catalog.isPending
                        ? "loadingRubrics"
                        : "unavailableRubric",
                    )}
                  />
                ) : (
                  t("noRubric")
                )}
              </h3>
              {bank.editable && (
                <label className="flex min-h-9 items-center gap-2 text-xs font-medium text-muted-foreground">
                  <Checkbox
                    checked={
                      questions.every((q) => selected.includes(q.id))
                        ? true
                        : questions.some((q) => selected.includes(q.id))
                          ? "indeterminate"
                          : false
                    }
                    disabled={disabled || hasPending || bulk.isPending}
                    onCheckedChange={(checked) =>
                      setSelected((previous) =>
                        checked === true
                          ? [
                              ...new Set([
                                ...previous,
                                ...questions.map((q) => q.id),
                              ]),
                            ]
                          : previous.filter(
                              (value) => !questions.some((q) => q.id === value),
                            ),
                      )
                    }
                  />
                  {t("selectGroupCount", { count: questions.length })}
                </label>
              )}
              {!bank.editable && (
                <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground tabular-nums">
                  {t("groupCount", { count: questions.length })}
                </span>
              )}
            </div>
            <ol className="divide-y">
              {(expandedGroups.has(id)
                ? questions
                : questions.slice(0, GROUP_PREVIEW)
              ).map((question) => {
                const index = bank.questions.indexOf(question);
                return (
                  <li
                    key={question.id}
                    id={`question-${question.id}`}
                    tabIndex={-1}
                    className="scroll-mt-28 px-4 py-3 transition-colors outline-none hover:bg-muted/25 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rolecue-brand sm:px-5"
                  >
                    <div
                      className={
                        bank.editable
                          ? "grid grid-cols-[1rem_minmax(0,1fr)] items-start gap-3"
                          : ""
                      }
                    >
                      {bank.editable && (
                        <Checkbox
                          className="mt-1"
                          aria-label={t("selectQuestion", {
                            number: index + 1,
                          })}
                          checked={selected.includes(question.id)}
                          disabled={disabled || hasPending || bulk.isPending}
                          onCheckedChange={(checked) =>
                            toggle(question.id, checked === true)
                          }
                        />
                      )}
                      {renderQuestion(question, index)}
                    </div>
                    <div
                      className={cn(
                        "mt-2 flex flex-wrap items-center justify-between gap-2",
                        bank.editable ? "pl-7 sm:pl-[3.25rem]" : "pl-7",
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <GradingBadge
                          issues={
                            question.grading_incomplete
                              ? question.grading_issues.map((issue) =>
                                  t(`issues.${issue}`),
                                )
                              : []
                          }
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
                            question.grading_incomplete
                              ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                          )}
                        >
                          {question.grading_incomplete ? (
                            <CircleAlert className="size-3" aria-hidden />
                          ) : (
                            <Check
                              className="size-3"
                              strokeWidth={2.5}
                              aria-hidden
                            />
                          )}
                          {t(
                            question.grading_incomplete
                              ? "needsConfiguration"
                              : "configured",
                          )}
                        </GradingBadge>
                        {renderFooterMeta?.(question)}
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 rounded-full px-3 text-xs font-medium text-rolecue-brand hover:bg-rolecue-brand/10 hover:text-rolecue-brand"
                        disabled={hasPending || bulk.isPending || disabled}
                        aria-label={t(bank.editable ? "review" : "viewFull", {
                          number: index + 1,
                        })}
                        onClick={(event) => {
                          lastTrigger.current = event.currentTarget;
                          setApplied(null);
                          setWorkspace({ kind: "grading", question });
                        }}
                      >
                        {t(bank.editable ? "reviewShort" : "viewShort")}
                        <ChevronRight className="size-4" aria-hidden />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ol>
            {questions.length > GROUP_PREVIEW && (
              <div className="border-t px-4 py-1.5">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-xs"
                  aria-expanded={expandedGroups.has(id)}
                  onClick={() =>
                    setExpandedGroups((previous) => {
                      const next = new Set(previous);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    })
                  }
                >
                  {expandedGroups.has(id)
                    ? t("showFewer")
                    : t("showMore", {
                        count: questions.length - GROUP_PREVIEW,
                      })}
                </Button>
              </div>
            )}
          </section>
        );
      })}

      <Dialog
        open={workspace !== null}
        onOpenChange={(next) => {
          if (!next) requestClose();
        }}
      >
        <DialogContent
          className="motion-reduce:animate-none! max-h-[90dvh] overflow-y-auto p-5 sm:max-w-2xl sm:p-6"
          overlayClassName="motion-reduce:animate-none"
          // The rubric picker is the first control. Focusing it would open its list as soon as the popup opens.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const id = revealAfterClose.current;
            if (!id) {
              // Put focus back without scrolling: the question may have moved to another group.
              if (lastTrigger.current?.isConnected)
                lastTrigger.current.focus({ preventScroll: true });
              return;
            }
            revealAfterClose.current = null;
            requestAnimationFrame(() => {
              const element = document.getElementById(`question-${id}`);
              element?.scrollIntoView?.({
                block: "center",
                behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
                  .matches
                  ? "auto"
                  : "smooth",
              });
              element?.focus({ preventScroll: true });
            });
          }}
        >
          <DialogHeader>
            <DialogTitle
              className="pr-8 text-xl tracking-tight"
              aria-label={
                workspace?.kind === "grading"
                  ? t(bank.editable ? "review" : "viewFull", { number })
                  : undefined
              }
            >
              {workspace?.kind === "new"
                ? bankT("add.label")
                : workspace?.kind === "bulk"
                  ? t("bulkTitle")
                  : t(bank.editable ? "reviewShort" : "viewShort")}
            </DialogTitle>
            <DialogDescription className="leading-relaxed">
              {workspace?.kind === "new"
                ? t("newQuestionHint")
                : workspace?.kind === "bulk"
                  ? t("bulkPurpose")
                  : t("editorHint")}
            </DialogDescription>
          </DialogHeader>
          {workspace?.kind === "new" && onAddQuestion && (
            <QuestionEditor
              id="new-question"
              label={bankT("add.label")}
              maxLength={bank.max_question_length}
              pending={adding}
              error={addError}
              serverError={addServerError}
              submitLabel={bankT("add.submit")}
              pendingLabel={bankT("add.pending")}
              onDirtyChange={onNewQuestionDirtyChange}
              onCancel={requestClose}
              onSubmit={async (content) => {
                const question = await onAddQuestion(content);
                if (!question) return false;
                onNewQuestionDirtyChange(false);
                setWorkspace({ kind: "grading", question });
                return true;
              }}
            />
          )}
          {selectedQuestion && (
            <>
              <section
                aria-label={t("questionLabel", { number })}
                className="rounded-xl border border-l-4 border-rolecue-brand/20 border-l-rolecue-brand bg-rolecue-brand/10 px-4 py-3"
              >
                <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-rolecue-brand uppercase">
                  <CircleHelp className="size-3.5" aria-hidden />
                  {t("questionLabel", { number })}
                </p>
                <p className="text-base leading-relaxed font-semibold whitespace-pre-line wrap-anywhere">
                  {selectedQuestion.content}
                </p>
              </section>
              <GradingEditor
                key={selectedQuestion.id}
                expanded
                question={selectedQuestion}
                number={number}
                bank={bank}
                postingId={postingId}
                rubrics={catalog.data ?? []}
                onSaved={(saved) => {
                  onSaved([saved]);
                  setWorkspace({ kind: "grading", question: saved });
                }}
                onDirtyChange={markDirty}
                onPendingChange={markPending}
                onDone={() => closeWorkspace(true)}
              />
              {catalog.isPending && (
                <p role="status" className="text-sm text-muted-foreground">
                  {t("loadingRubrics")}
                </p>
              )}
            </>
          )}
          {workspace?.kind === "bulk" &&
            (applied ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3 rounded-xl bg-(--rolecue-status-on-bg) p-4 text-(--rolecue-status-on-ink)">
                  <Check className="mt-0.5 size-5 shrink-0" aria-hidden />
                  <p className="text-sm font-medium">{t("bulkSaved")}</p>
                </div>
                <Button
                  className="min-h-11 rounded-full"
                  onClick={() =>
                    setWorkspace({
                      kind: "grading",
                      question:
                        applied.find((q) => q.grading_incomplete) ?? applied[0],
                    })
                  }
                >
                  {t("reviewUpdated")}
                  <ArrowRight className="size-4" aria-hidden />
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm font-medium text-rolecue-brand">
                  {t("selected", {
                    count: selected.length,
                    max: bank.max_bulk_questions,
                  })}
                </p>
                <RubricPicker
                  id="bulk-rubric"
                  rubrics={catalog.data ?? []}
                  value={rubricId}
                  onChange={setRubricId}
                  disabled={catalog.isPending || bulk.isPending}
                />
                <p className="rounded-xl bg-amber-50 p-3 text-sm leading-relaxed text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                  {t("bulkHint")}
                </p>
                {bulk.isError && (
                  <ErrorState
                    description={errorMessage(bulk.error, t("bulkFailed"))}
                  >
                    <p>{t("bulkRetryHint")}</p>
                    <Button
                      type="button"
                      variant="outline"
                      className="cursor-pointer"
                      disabled={reloadingBank}
                      onClick={async () => {
                        setReloadingBank(true);
                        try {
                          await Promise.all([
                            queryClient.refetchQueries({
                              queryKey: questionBankKeys.detail(
                                user.id,
                                postingId,
                              ),
                            }),
                            queryClient.refetchQueries({
                              queryKey: rubricKeys.active(user.id),
                            }),
                          ]);
                          bulk.reset();
                        } finally {
                          setReloadingBank(false);
                        }
                      }}
                    >
                      {reloadingBank && (
                        <LoaderCircle
                          className="size-4 animate-spin motion-reduce:animate-none"
                          aria-hidden
                        />
                      )}
                      {t("reload")}
                    </Button>
                  </ErrorState>
                )}
                <Button
                  className="min-h-11 rounded-full"
                  disabled={
                    !rubricId ||
                    catalog.isPending ||
                    catalog.isError ||
                    bulk.isPending ||
                    selected.length > bank.max_bulk_questions
                  }
                  onClick={() => bulk.mutate()}
                  aria-busy={bulk.isPending}
                >
                  {bulk.isPending && (
                    <LoaderCircle
                      className="size-4 animate-spin motion-reduce:animate-none"
                      aria-hidden
                    />
                  )}
                  {t("apply")}
                </Button>
              </div>
            ))}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={discardOpen}
        title={t("leaveTitle")}
        description={t("closeDraftHint")}
        cancelLabel={t("stay")}
        confirmLabel={t("discardDraft")}
        onCancel={() => setDiscardOpen(false)}
        onConfirm={() => closeWorkspace()}
      />
    </div>
  );
}

function RubricGroupName({
  id,
  name,
  load,
  fallback,
}: {
  id: string;
  name?: string;
  load: boolean;
  fallback: string;
}) {
  const user = useSessionUser();
  const rubric = useQuery({
    queryKey: rubricKeys.detail(user.id, id),
    queryFn: ({ signal }) => getRubric(id, signal),
    enabled: load,
    retry: false,
  });
  return name ?? rubric.data?.name ?? fallback;
}

// The status pill. When something is missing the reason sits in a tooltip (and stays readable to screen readers).
function GradingBadge({
  issues,
  className,
  children,
}: {
  issues: string[];
  className: string;
  children: ReactNode;
}) {
  if (issues.length === 0) return <span className={className}>{children}</span>;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={cn(className, "cursor-help")} tabIndex={0}>
            {children}
            <span className="sr-only">: {issues.join(", ")}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="text-xs">
          {issues.join(" · ")}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
