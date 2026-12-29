"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useWatch, type Control } from "react-hook-form";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { ArrowRight, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePlaceName } from "@/features/locations/places";
import { useEmploymentType } from "@/lib/i18n/employment-type";
import { useSeniorityLevel } from "@/lib/i18n/seniority-level";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { salaryRange } from "@/lib/salary/salary-range";
import { checkDraft } from "../api/job-postings";
import {
  draftBody,
  type DraftIssue,
  type PostingValues,
} from "../schemas/job-posting-schema";
import { apiError } from "../utils/api-error";

/** The form field a remark is about, for focusing it. */
export function draftIssueField(issue: DraftIssue, values: PostingValues) {
  switch (issue.field) {
    case "salary":
      return "salary_min" as const;
    case "requirement": {
      const index = values.requirements.findIndex(
        (row) => row.name.trim() === issue.requirement,
      );
      return `requirements.${Math.max(index, 0)}.name` as const;
    }
    default:
      return issue.field;
  }
}

// What the AI said about one set of inputs. The Recruiter answers it once: the same inputs are not sent, or
// shown after "Continue anyway", a second time.
type Remarks = { key: string; values: PostingValues; issues: DraftIssue[] };

/**
 * Asks the AI about a posting before it is saved. `run` calls `save` when there is nothing to say, when the
 * Recruiter continues anyway, and when the AI gives no answer: the check never stops a save.
 */
export function useDraftCheck(isRelevant: (issue: DraftIssue) => boolean) {
  const t = useTranslations("recruiter.postings.draftCheck");
  const locale = useLocale();
  const [checking, setChecking] = useState(false);
  const [remarks, setRemarks] = useState<Remarks | null>(null);
  const [open, setOpen] = useState(false);
  const [continued, setContinued] = useState(false);
  const accepted = useRef<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const pendingSave = useRef<((checked: boolean) => void) | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const run = async (
    values: PostingValues,
    save: (checked: boolean) => void,
  ) => {
    if (request.current) return;
    const body = draftBody(values);
    const key = JSON.stringify(body);
    if (accepted.current === key) return save(true);
    const show = (next: Remarks) => {
      pendingSave.current = save;
      setRemarks(next);
      setContinued(false);
      setOpen(true);
    };
    if (remarks?.key === key) return show(remarks);
    const controller = new AbortController();
    request.current = controller;
    setChecking(true);
    let issues: DraftIssue[] | null = null;
    try {
      issues = (await checkDraft(body, locale, controller.signal)).filter(
        isRelevant,
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      // Input the server refuses is refused by the save too, which shows it under its field.
      if (apiError(error).status !== 400)
        gooeyToast.warning(t("unavailable"), {
          description: t("unavailableHint"),
        });
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setChecking(false);
    }
    // The Recruiter left the page while the AI was reading.
    if (controller.signal.aborted) return;
    if (issues?.length) return show({ key, values, issues });
    setRemarks(null);
    if (issues) accepted.current = key;
    save(issues !== null);
  };

  return {
    checking,
    open,
    remarks,
    /** The remarks the Recruiter went back to work on. */
    unanswered: open || continued ? null : remarks,
    run: (values: PostingValues, save: (checked: boolean) => void) =>
      void run(values, save),
    goBack: () => setOpen(false),
    /** Drops one remark: it was acted on, or the Recruiter keeps what was typed. */
    dismiss: (issue: DraftIssue) =>
      setRemarks(
        (current) =>
          current && {
            ...current,
            issues: current.issues.filter((other) => other !== issue),
          },
      ),
    /** The inputs changed inside the dialog: treat these as the answered ones before saving again. */
    accept: (values: PostingValues) => {
      accepted.current = JSON.stringify(draftBody(values));
      setRemarks(null);
      setOpen(false);
    },
    continueAnyway: () => {
      accepted.current = remarks?.key ?? null;
      setContinued(true);
      setOpen(false);
      pendingSave.current?.(true);
    },
  };
}

/** The remarks, one card each: the field, what was entered, and what to change. */
export function DraftIssueList({
  issues,
  values,
  actions,
}: {
  issues: DraftIssue[];
  values: PostingValues;
  /** Buttons under one remark. */
  actions?: (issue: DraftIssue) => ReactNode;
}) {
  const t = useTranslations("recruiter.postings.draftCheck");
  const fmt = useFormatters();
  const placeName = usePlaceName();
  const employmentType = useEmploymentType();
  const seniorityLevel = useSeniorityLevel();
  const entered = (issue: DraftIssue) => {
    switch (issue.field) {
      case "requirement":
        return issue.requirement;
      case "seniority_level":
        return seniorityLevel(values.seniority_level);
      case "location":
        return placeName(values.location.trim());
      case "employment_type":
        return values.employment_type && employmentType(values.employment_type);
      case "salary":
        return salaryRange(
          {
            salary_min: Number(values.salary_min),
            salary_max: Number(values.salary_max),
            salary_currency: values.salary_currency,
          },
          fmt,
          { from: (amount) => amount, upTo: (amount) => amount },
        );
      default:
        return null;
    }
  };
  const differs = ({ jd_level, jd_value }: DraftIssue) => {
    if (jd_level) {
      const level = seniorityLevel(jd_level);
      return jd_value
        ? t("differsLevel", { level, value: jd_value })
        : t("differsLevelNoQuote", { level });
    }
    return jd_value ? t("differs", { value: jd_value }) : t("differsNoQuote");
  };
  return (
    <ul className="divide-y rounded-xl border bg-card">
      {issues.map((issue) => {
        const value = entered(issue);
        return (
          <li
            key={`${issue.field}-${issue.requirement ?? ""}`}
            className="space-y-1.5 px-3.5 py-3 text-sm leading-relaxed [overflow-wrap:anywhere]"
          >
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span aria-hidden className="size-2 rounded-full bg-tone-sun" />
              <span className="font-semibold">{t(`field.${issue.field}`)}</span>
              {value && (
                <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium">
                  {value}
                </span>
              )}
            </p>
            <p className="first-letter:uppercase">
              {issue.reason ?? differs(issue)}
            </p>
            {(!issue.reason || issue.suggestion) && (
              <p className="flex items-start gap-1.5 text-muted-foreground">
                <ArrowRight
                  className="mt-1 size-3.5 shrink-0 text-brand-primary-ink"
                  aria-hidden
                />
                <span className="first-letter:uppercase">
                  {issue.reason ? issue.suggestion : t("differsHint")}
                </span>
              </p>
            )}
            {actions?.(issue)}
          </li>
        );
      })}
    </ul>
  );
}

// A remark is out of date once its field was changed.
function stillStands(
  issue: DraftIssue,
  before: PostingValues,
  now: PostingValues,
) {
  switch (issue.field) {
    case "requirement":
      return now.requirements.some(
        (row) => row.name.trim() === issue.requirement,
      );
    case "salary":
      return (["salary_min", "salary_max", "salary_currency"] as const).every(
        (name) => now[name] === before[name],
      );
    default:
      return now[issue.field] === before[issue.field];
  }
}

/** Keeps the remarks in sight while the Recruiter works on them; each goes away when its field is changed. */
export function DraftRemarksNotice({
  remarks,
  control,
}: {
  remarks: Remarks;
  control: Control<PostingValues>;
}) {
  const t = useTranslations("recruiter.postings.draftCheck");
  const now = useWatch({ control }) as PostingValues;
  const issues = remarks.issues.filter((issue) =>
    stillStands(issue, remarks.values, { ...remarks.values, ...now }),
  );
  if (issues.length === 0) return null;
  return (
    <section aria-label={t("title", { count: issues.length })}>
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <Sparkles className="size-4 text-tone-sun" aria-hidden />
        {t("title", { count: issues.length })}
      </h2>
      <DraftIssueList issues={issues} values={remarks.values} />
    </section>
  );
}

export function DraftCheckDialog({
  open,
  remarks,
  onBack,
  onBackFocus,
  onContinue,
  onRemove,
  onKeep,
}: {
  open: boolean;
  remarks: Remarks | null;
  onBack: () => void;
  /** Moves the focus to the first field to change, after the dialog has closed. */
  onBackFocus: () => void;
  onContinue: () => void;
  /** Removes what a remark is about: the requirement, or the note. */
  onRemove?: (issue: DraftIssue) => void;
  onKeep?: (issue: DraftIssue) => void;
}) {
  const t = useTranslations("recruiter.postings.draftCheck");
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onBack()}>
      <DialogContent
        className="flex max-h-[min(40rem,88dvh)] flex-col gap-4 rounded-2xl p-6 sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onBackFocus();
        }}
      >
        <DialogHeader>
          <div className="flex items-start gap-3.5 pr-6">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-tone-sun-soft text-tone-sun ring-1 ring-tone-sun/25">
              <Sparkles className="size-5" aria-hidden />
            </div>
            <div className="space-y-1.5 text-left">
              <DialogTitle className="text-base leading-snug font-semibold">
                {t("title", { count: remarks?.issues.length ?? 0 })}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {t("listLabel")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div
          className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2"
          tabIndex={0}
          role="group"
          aria-label={t("listLabel")}
        >
          {remarks && (
            <DraftIssueList
              issues={remarks.issues}
              values={remarks.values}
              actions={(issue) =>
                onRemove &&
                onKeep &&
                (issue.field === "requirement" ||
                  issue.field === "refinement_note") && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="cursor-pointer border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => onRemove(issue)}
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                      {t(
                        issue.field === "requirement"
                          ? "removeRequirement"
                          : "clearNote",
                      )}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="cursor-pointer"
                      onClick={() => onKeep(issue)}
                    >
                      {t("keep")}
                    </Button>
                  </div>
                )
              }
            />
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t("keptIsUsed")}</p>
        <DialogFooter className="gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="h-10 cursor-pointer rounded-full px-5"
            onClick={onContinue}
          >
            {t(remarks?.issues.length ? "continue" : "saveNow")}
          </Button>
          <Button
            type="button"
            className="h-10 cursor-pointer rounded-full px-5"
            onClick={onBack}
          >
            {t("back")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
