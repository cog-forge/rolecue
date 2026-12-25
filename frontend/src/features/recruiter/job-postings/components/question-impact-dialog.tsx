"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  ListChecks,
  LoaderCircle,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSeniorityLevel } from "@/lib/i18n/seniority-level";
import { cn } from "@/lib/utils";
import type { QuestionImpact } from "../schemas/job-posting-schema";

/** What happens to the posting's questions: keep them all, drop those that no longer fit, or drop them all. */
export type QuestionChoice = "keep" | "drop" | "all";

export type ReviewedQuestion = { id: string; content: string };

/** What AI recommends. It never recommends losing a question that still fits, unless hardly any does. */
export function recommendedChoice(
  impact: QuestionImpact,
  total: number,
): QuestionChoice {
  const outdated = impact.outdated_question_ids.length;
  if (outdated === 0) return "keep";
  return outdated >= total ? "all" : "drop";
}

/**
 * Asks what to do with the questions of a rejected posting when an edit changes what they were written from.
 * `impact` is undefined while AI compares the versions, and null when it gave no answer: the Recruiter then
 * chooses without a recommendation.
 */
export function QuestionImpactDialog({
  open,
  postingId,
  impact,
  questions,
  total,
  saving,
  onBack,
  onSave,
}: {
  open: boolean;
  postingId: string;
  impact: QuestionImpact | null | undefined;
  /** The questions as far as they are loaded; the ones that no longer fit are shown by their text. */
  questions: ReviewedQuestion[];
  total: number;
  saving: boolean;
  onBack: () => void;
  onSave: (choice: QuestionChoice) => void;
}) {
  const t = useTranslations("recruiter.postings.questionImpact");
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !saving && onBack()}>
      <DialogContent className="flex h-[min(42rem,90dvh)] flex-col gap-4 rounded-2xl p-6 sm:max-w-xl">
        <DialogHeader>
          <div className="flex items-start gap-3.5 pr-6">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-primary/12 text-brand-primary-ink ring-1 ring-brand-primary/25">
              <ListChecks className="size-5" aria-hidden />
            </div>
            <div className="space-y-1.5 text-left">
              <DialogTitle className="text-base leading-snug font-semibold">
                {t(impact === undefined ? "checking" : "title")}
              </DialogTitle>
              <DialogDescription className="text-sm leading-relaxed">
                {impact === undefined
                  ? t("checkingHint", { count: total })
                  : t("description", { count: total })}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        {impact === undefined ? (
          <>
            <div
              role="status"
              className="min-h-0 flex-1 space-y-3 overflow-hidden"
            >
              <span className="sr-only">{t("checking")}</span>
              <Skeleton className="h-20 rounded-xl" />
              <Skeleton className="h-20 rounded-xl" />
              <Skeleton className="h-16 rounded-xl" />
              <Skeleton className="h-16 rounded-xl" />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-10 cursor-pointer rounded-full px-5"
                disabled={saving}
                onClick={onBack}
              >
                {t("back")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <Choices
            postingId={postingId}
            impact={impact}
            questions={questions}
            total={total}
            saving={saving}
            onBack={onBack}
            onSave={onSave}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Choices({
  postingId,
  impact,
  questions,
  total,
  saving,
  onBack,
  onSave,
}: {
  postingId: string;
  impact: QuestionImpact | null;
  questions: ReviewedQuestion[];
  total: number;
  saving: boolean;
  onBack: () => void;
  onSave: (choice: QuestionChoice) => void;
}) {
  const t = useTranslations("recruiter.postings.questionImpact");
  const tCommon = useTranslations("common");
  const seniorityLevel = useSeniorityLevel();
  const id = useId();
  const recommended = impact && recommendedChoice(impact, total);
  // Without AI's answer the choice that loses nothing is selected.
  const [choice, setChoice] = useState<QuestionChoice>(recommended ?? "keep");
  const outdated = impact?.outdated_question_ids.length ?? 0;
  const outdatedQuestions = questions.filter((question) =>
    impact?.outdated_question_ids.includes(question.id),
  );
  const options: QuestionChoice[] =
    outdated > 0 && outdated < total
      ? ["keep", "drop", "all"]
      : ["keep", "all"];
  const counts = { count: total, outdated, left: total - outdated };
  const value = (kind: string, text: string) =>
    kind === "seniority_level" ? seniorityLevel(text) : text;

  return (
    <>
      <div className="-mx-2 min-h-0 flex-1 space-y-5 overflow-y-auto px-2 pb-1">
        {impact === null && (
          <p
            role="status"
            className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-3 text-sm leading-relaxed"
          >
            <TriangleAlert
              className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
              aria-hidden
            />
            {t("unavailable")}
          </p>
        )}
        {impact && impact.changes.length > 0 && (
          <section aria-labelledby={`${id}-changes`}>
            <h3 id={`${id}-changes`} className="mb-2 text-sm font-semibold">
              {t("changesTitle")}
            </h3>
            <ul className="space-y-2">
              {impact.changes.map((change, index) => (
                <li
                  key={index}
                  className="space-y-1.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-3 text-sm leading-relaxed [overflow-wrap:anywhere]"
                >
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold">
                      {t(`kind.${change.kind}`)}
                    </span>
                    {change.before && (
                      <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                        <span className="sr-only">{t("before")} </span>
                        {value(change.kind, change.before)}
                      </span>
                    )}
                    <ArrowRight
                      className="size-3.5 shrink-0 text-amber-700 dark:text-amber-300"
                      aria-hidden
                    />
                    <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-xs font-medium text-amber-900 dark:text-amber-200">
                      <span className="sr-only">{t("after")} </span>
                      {change.after
                        ? value(change.kind, change.after)
                        : t("gone")}
                    </span>
                  </p>
                  {change.reason && (
                    <p className="first-letter:uppercase">{change.reason}</p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        {outdatedQuestions.length > 0 && (
          <section aria-labelledby={`${id}-outdated`}>
            <h3 id={`${id}-outdated`} className="mb-2 text-sm font-semibold">
              {t("outdatedTitle", counts)}
            </h3>
            <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere] marker:text-amber-600">
              {outdatedQuestions.map((question) => (
                <li key={question.id}>{question.content}</li>
              ))}
            </ul>
          </section>
        )}
        <section aria-labelledby={`${id}-choice`}>
          <h3 id={`${id}-choice`} className="mb-2 text-sm font-semibold">
            {t("choiceTitle")}
          </h3>
          <RadioGroup
            aria-labelledby={`${id}-choice`}
            value={choice}
            disabled={saving}
            onValueChange={(next) => setChoice(next as QuestionChoice)}
          >
            {options.map((option) => (
              <label
                key={option}
                htmlFor={`${id}-${option}`}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors hover:bg-muted/50",
                  choice === option &&
                    (option === "all"
                      ? "border-destructive/50 bg-destructive/[0.06] hover:bg-destructive/[0.06]"
                      : "border-brand-primary/50 bg-brand-primary/10 hover:bg-brand-primary/10"),
                )}
              >
                <RadioGroupItem
                  id={`${id}-${option}`}
                  value={option}
                  aria-describedby={`${id}-${option}-hint`}
                  className="mt-0.5"
                />
                <span className="min-w-0 space-y-0.5 text-sm leading-relaxed">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                    {t(`option.${option}.label`, counts)}
                    {option === recommended && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-brand-primary/15 px-2 py-0.5 text-xs font-medium text-brand-primary-ink">
                        <Sparkles className="size-3" aria-hidden />
                        {t("recommended")}
                      </span>
                    )}
                  </span>
                  <span
                    id={`${id}-${option}-hint`}
                    className="block text-muted-foreground"
                  >
                    {t(`option.${option}.hint`, counts)}
                  </span>
                </span>
              </label>
            ))}
          </RadioGroup>
          {choice !== "keep" && (
            <p className="mt-2 text-sm">
              <Link
                href={routes.recruiter.jobPostingQuestions(postingId)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-brand-primary-ink underline underline-offset-4"
              >
                {t("saveToBank")}
                <span className="sr-only">
                  {" "}
                  {tCommon("labels.opensInNewTab")}
                </span>
              </Link>
            </p>
          )}
        </section>
      </div>
      <DialogFooter className="gap-2 sm:justify-end">
        <Button
          type="button"
          variant="outline"
          className="h-10 cursor-pointer rounded-full px-5"
          disabled={saving}
          onClick={onBack}
        >
          {t("back")}
        </Button>
        <Button
          type="button"
          variant={choice === "all" ? "destructive" : "default"}
          className="h-10 cursor-pointer rounded-full px-5"
          disabled={saving}
          aria-busy={saving}
          onClick={() => onSave(choice)}
        >
          {saving && (
            <LoaderCircle
              className="size-4 animate-spin motion-reduce:animate-none"
              aria-hidden
            />
          )}
          {t(`save.${choice}`, counts)}
        </Button>
      </DialogFooter>
    </>
  );
}
