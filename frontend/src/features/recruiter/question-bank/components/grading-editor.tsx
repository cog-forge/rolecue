"use client";

import { requiredStar } from "@/components/ui/required-mark";
import { useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Check, ChevronDown, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { InfoTip } from "@/components/ui/info-tip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { RubricPicker } from "@/features/rubrics/components/rubric-picker";
import type { Rubric } from "@/features/rubrics/schemas/rubric-schema";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { getBank, saveGrading } from "../api/question-bank";
import {
  difficulties,
  type Bank,
  type BankQuestion,
  type Difficulty,
} from "../schemas/question-bank-schema";
import {
  answerWordCount,
  createGradingSchema,
  type GradingValues,
} from "../schemas/grading-schema";
import { apiError } from "../utils/api-error";

const valuesOf = (question: BankQuestion): GradingValues => ({
  difficulty: question.difficulty,
  rubric_id: question.rubric_id ?? "",
  expected_answer: question.expected_answer ?? "",
  reviewed: false,
});
export function GradingEditor({
  question,
  expanded = false,
  onDone,
  disabled = false,
  number,
  postingId,
  bank,
  rubrics,
  onSaved,
  onDirtyChange,
  onPendingChange,
}: {
  question: BankQuestion;
  expanded?: boolean;
  onDone?: () => void;
  disabled?: boolean;
  number: number;
  postingId: string;
  bank: Bank;
  rubrics: Rubric[];
  onSaved: (question: BankQuestion) => void;
  onDirtyChange: (id: string, dirty: boolean) => void;
  onPendingChange: (id: string, pending: boolean) => void;
}) {
  const t = useTranslations("recruiter.questionBank.grading");
  const tDifficulty = useTranslations("recruiter.questionBank.difficulty");
  const common = useTranslations("common");
  const errorMessage = useApiErrorMessage();
  const [open, setOpen] = useState(false);
  const [baseline, setBaseline] = useState(question);
  const [current, setCurrent] = useState<BankQuestion | null>(null);
  const [conflicted, setConflicted] = useState(false);
  const schema = useMemo(() => createGradingSchema(), []);
  const form = useForm<GradingValues>({
    defaultValues: valuesOf(question),
    resolver: zodResolver(schema),
    mode: "onChange",
  });
  const values = useWatch({ control: form.control });
  const text = values.expected_answer ?? "";
  const rubricChanged = (values.rubric_id || null) !== baseline.rubric_id;
  const mustReview =
    !!values.rubric_id &&
    !!text.trim() &&
    (rubricChanged || baseline.expected_answer === null);
  const { isDirty: dirty, isValid } = form.formState;
  const save = useMutation({
    mutationFn: (draft: GradingValues) =>
      saveGrading(postingId, question.id, {
        difficulty: draft.difficulty,
        rubric_id: draft.rubric_id || null,
        expected_answer: draft.expected_answer.trim() || null,
        previous_revision: baseline.revision,
      }),
    onSuccess: (saved) => {
      setBaseline(saved);
      form.reset(valuesOf(saved));
      setConflicted(false);
      setCurrent(null);
      onSaved(saved);
    },
    onError: (error) => {
      if (apiError(error).code === "QUESTION_STALE") setConflicted(true);
    },
  });
  const reload = useMutation({
    mutationFn: async () => {
      const fresh = await getBank(postingId);
      const found = fresh.questions.find((q) => q.id === question.id);
      if (!found) throw new Error("question missing");
      return found;
    },
    onSuccess: setCurrent,
  });
  useEffect(() => {
    onDirtyChange(question.id, dirty);
  }, [dirty, question.id, onDirtyChange]);
  useEffect(() => {
    onPendingChange(question.id, save.isPending);
  }, [save.isPending, question.id, onPendingChange]);
  useEffect(
    () => () => {
      onDirtyChange(question.id, false);
      onPendingChange(question.id, false);
    },
    [question.id, onDirtyChange, onPendingChange],
  );
  const id = `grading-${question.id}`;
  return (
    <div className={cn("space-y-3", !expanded && "mt-3 pl-0 sm:pl-11")}>
      {question.grading_issues.includes("answer_review") && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-tone-sun/25 bg-tone-sun-soft px-3 py-2 text-sm text-tone-sun"
        >
          <span>{t("issues.answer_review")}</span>
          <Button
            variant="outline"
            className="min-h-11 text-xs"
            // Not while there are unsaved edits: confirming would save the stored values over them.
            disabled={disabled || save.isPending || dirty}
            // Saving the same answer again is the Recruiter saying it still describes the question.
            onClick={() => save.mutate(valuesOf(question))}
          >
            <Check className="size-3.5" aria-hidden />
            {t("confirmAnswer")}
          </Button>
        </div>
      )}
      {!expanded && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={
              question.grading_incomplete
                ? "text-xs font-medium text-tone-sun"
                : "text-xs text-muted-foreground"
            }
          >
            {question.grading_incomplete ? (
              <>
                {t("needsConfiguration")}
                {question.grading_issues.length > 0 &&
                  ` · ${question.grading_issues.map((issue) => t(`issues.${issue}`)).join(" · ")}`}
              </>
            ) : (
              <span className="inline-flex items-center gap-1">
                <Check className="size-3.5" aria-hidden />
                {t("configured")}
              </span>
            )}
          </span>
          <Button
            variant="ghost"
            className="min-h-11 text-xs"
            aria-label={t(bank.editable ? "review" : "viewFull", { number })}
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(!open)}
          >
            {t(bank.editable ? "reviewShort" : "viewShort")}
            <ChevronDown className="size-3.5" aria-hidden />
          </Button>
        </div>
      )}
      <div
        id={id}
        hidden={!expanded && !open}
        className={
          expanded
            ? ""
            : "rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-4"
        }
      >
        {!bank.editable ? (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">
              {t("difficulty")}
            </p>
            <p className="text-sm">{tDifficulty(question.difficulty)}</p>
            <p className="text-xs font-medium text-muted-foreground">
              {t("answer")}
            </p>
            <p className="text-sm whitespace-pre-line wrap-anywhere">
              {question.expected_answer ?? t("noAnswer")}
            </p>
          </div>
        ) : (
          <form
            className="space-y-5"
            aria-label={t("review", { number })}
            onSubmit={(event) =>
              void form.handleSubmit(
                (draft) => {
                  if (!conflicted && (!mustReview || draft.reviewed))
                    save.mutate(draft);
                },
                () => {
                  const formEl = event.currentTarget;
                  requestAnimationFrame(() => {
                    const target = formEl.querySelector<HTMLElement>(
                      '[aria-invalid="true"], [role="alert"]',
                    );
                    if (!target) return;
                    const reducedMotion =
                      typeof window !== "undefined" &&
                      window.matchMedia?.("(prefers-reduced-motion: reduce)")
                        .matches;
                    target.scrollIntoView?.({
                      behavior: reducedMotion ? "auto" : "smooth",
                      block: "center",
                    });
                    if (target.getAttribute("aria-invalid") === "true") {
                      target.focus?.({ preventScroll: true });
                    }
                  });
                },
              )(event)
            }
          >
            <div className="space-y-3">
              <p className="text-sm font-semibold">{t("rubricStep")}</p>
              <RubricPicker
                id={`${id}-rubric`}
                rubrics={rubrics}
                value={values.rubric_id ?? ""}
                onChange={(value) => {
                  form.setValue("rubric_id", value, {
                    shouldDirty: true,
                    shouldValidate: true,
                  });
                  form.setValue("reviewed", false);
                }}
                disabled={save.isPending || disabled}
                allowClear
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor={`${id}-difficulty`}
                className="text-sm font-medium"
              >
                {t("difficulty")}
              </label>
              <Select
                value={values.difficulty ?? baseline.difficulty}
                onValueChange={(value) =>
                  form.setValue("difficulty", value as Difficulty, {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
                disabled={save.isPending || disabled}
              >
                <SelectTrigger
                  id={`${id}-difficulty`}
                  className="min-h-11 w-full rounded-xl sm:w-56"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {difficulties.map((step) => (
                    <SelectItem key={step} value={step}>
                      {tDifficulty(step)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-3 pb-1">
                <label
                  htmlFor={`${id}-answer`}
                  className={cn("text-sm font-medium", requiredStar)}
                >
                  {t("answer")}
                </label>
                <p
                  id={`${id}-counter`}
                  className="text-xs text-muted-foreground tabular-nums"
                >
                  {t("counter", {
                    words: answerWordCount(text),
                    characters: Array.from(text.trim()).length,
                  })}
                </p>
              </div>
              <Textarea
                id={`${id}-answer`}
                rows={5}
                className="min-h-36 rounded-xl bg-card text-[15px] leading-relaxed"
                disabled={save.isPending || disabled}
                {...form.register("expected_answer")}
                aria-required
                aria-invalid={!!form.formState.errors.expected_answer}
                aria-describedby={`${id}-counter${form.formState.errors.expected_answer ? ` ${id}-error` : ""}`}
              />
              {form.formState.errors.expected_answer && (
                <p
                  id={`${id}-error`}
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {form.formState.errors.expected_answer.message}
                </p>
              )}
            </div>
            {(rubricChanged || baseline.expected_answer === null) && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-tone-sun/25 bg-tone-sun-soft px-4 py-2.5">
                {mustReview ? (
                  <label className="flex min-h-9 flex-1 items-center gap-3 text-sm font-medium">
                    <Checkbox
                      checked={values.reviewed ?? false}
                      onCheckedChange={(checked) =>
                        form.setValue("reviewed", checked === true, {
                          shouldDirty: true,
                          shouldValidate: true,
                        })
                      }
                      disabled={save.isPending || disabled}
                    />
                    {t("confirmed")}
                  </label>
                ) : (
                  <p className="flex-1 text-sm font-medium">
                    {t("mustReview")}
                  </p>
                )}
                <InfoTip label={t("mustReview")}>{t("reviewHint")}</InfoTip>
              </div>
            )}
            {conflicted && (
              <div
                role="alert"
                className="space-y-3 rounded-lg border border-destructive/40 p-3"
              >
                <p className="text-sm font-medium">{t("stale")}</p>
                <p className="text-xs text-muted-foreground">
                  {t("staleHint")}
                </p>
                {!current ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => reload.mutate()}
                    disabled={reload.isPending}
                  >
                    {t("reload")}
                  </Button>
                ) : (
                  <>
                    <div className="space-y-2 text-sm">
                      <p className="font-medium">{t("current")}</p>
                      <p className="wrap-anywhere">{current.content}</p>
                      <p>{tDifficulty(current.difficulty)}</p>
                      <p className="wrap-anywhere">
                        {rubrics.find((r) => r.id === current.rubric_id)
                          ?.name ?? t("noRubric")}
                      </p>
                      <p className="whitespace-pre-line wrap-anywhere">
                        {current.expected_answer ?? t("noAnswer")}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setBaseline(current);
                        form.setValue("reviewed", false);
                        setCurrent(null);
                        setConflicted(false);
                        save.reset();
                      }}
                    >
                      {t("reapply")}
                    </Button>
                  </>
                )}
                {reload.isError && (
                  <p className="text-sm text-destructive">
                    {errorMessage(reload.error, t("reloadFailed"))}
                  </p>
                )}
              </div>
            )}
            {save.isError && !conflicted && (
              <p role="alert" className="text-sm text-destructive">
                {errorMessage(save.error, t("failed"))}
              </p>
            )}
            {save.isSuccess && !dirty && (
              <p
                role="status"
                className="rounded-xl bg-(--rolecue-status-on-bg) px-4 py-3 text-sm font-medium text-(--rolecue-status-on-ink)"
              >
                {t("saved")}
              </p>
            )}
            <div className="flex flex-wrap gap-2 border-t pt-4">
              <Button
                type="submit"
                className="min-h-11 rounded-full"
                disabled={
                  !dirty ||
                  disabled ||
                  !isValid ||
                  save.isPending ||
                  conflicted ||
                  (mustReview && !values.reviewed)
                }
                aria-busy={save.isPending}
              >
                {save.isPending && (
                  <LoaderCircle
                    className="size-4 animate-spin motion-reduce:animate-none"
                    aria-hidden
                  />
                )}
                {save.isPending ? common("actions.saving") : t("save")}
              </Button>
              {expanded ? (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 rounded-full"
                  disabled={dirty || save.isPending || conflicted}
                  onClick={onDone}
                >
                  {t("viewInGroup")}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-11"
                  disabled={save.isPending || disabled}
                  onClick={() => {
                    form.reset(valuesOf(baseline));
                    setOpen(false);
                    save.reset();
                  }}
                >
                  {common("actions.cancel")}
                </Button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
