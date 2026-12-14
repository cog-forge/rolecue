import { AlertTriangle, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { PostingStatus } from "../schemas/job-posting-schema";

type StepState = "done" | "current" | "upcoming" | "blocked";
type StepId =
  "requirements" | "bank" | "evaluation" | "review" | "funding" | "screening";
type Step = { id: StepId; detail: string; state: StepState };
type ProgressTranslator = ReturnType<
  typeof useTranslations<"recruiter.postings.progress">
>;

// The part of a posting the path needs; null while a new posting has not been saved yet.
export type ProgressPosting = {
  status: PostingStatus;
  review_submitted: boolean;
  core_question_count: number;
  target_question_count?: number | null;
  grading_ready?: boolean;
  coverage_blocked?: boolean;
  interview_slot?: number | null;
} | null;

function steps(
  posting: ProgressPosting,
  generating: boolean,
  t: ProgressTranslator,
): Step[] {
  const count = posting?.core_question_count ?? 0;
  const live =
    posting != null &&
    posting.status !== "pending" &&
    posting.status !== "rejected";
  const inReview = posting?.status === "pending" && posting.review_submitted;
  const rejected = posting?.status === "rejected";
  const hasBank = count > 0;
  const gradingReady = posting?.grading_ready ?? hasBank;
  const coverageBlocked = Boolean(posting?.coverage_blocked);
  const readyToSubmit = gradingReady && !coverageBlocked;

  const requirements: Step = posting
    ? {
        id: "requirements",
        detail: t("detail.requirementsSaved"),
        state: "done",
      }
    : {
        id: "requirements",
        detail: t("detail.requirementsReview"),
        state: "current",
      };
  const target = posting?.target_question_count ?? null;
  const bank: Step = generating
    ? { id: "bank", detail: t("detail.generating"), state: "current" }
    : hasBank
      ? {
          id: "bank",
          detail: gradingReady
            ? target
              ? `${count} / ${target}`
              : t("detail.questionCount", { count })
            : t("detail.gradingIncomplete"),
          state: gradingReady ? "done" : "current",
        }
      : {
          id: "bank",
          detail: posting
            ? target
              ? `0 / ${target}`
              : t("detail.questionCount", { count: 0 })
            : t("detail.generatedAfterConfirm"),
          state: posting ? "current" : "upcoming",
        };
  const review: Step = live
    ? { id: "review", detail: t("detail.approved"), state: "done" }
    : rejected
      ? { id: "review", detail: t("detail.changesRequested"), state: "blocked" }
      : inReview
        ? {
            id: "review",
            detail: t("detail.waitingForAdmin"),
            state: "current",
          }
        : {
            id: "review",
            detail: readyToSubmit
              ? t("detail.readyToSubmit")
              : t("detail.notSubmitted"),
            state: "upcoming",
          };
  const funded = posting?.interview_slot != null;
  const evaluation: Step = {
    id: "evaluation",
    detail:
      live || inReview
        ? t("detail.criteriaConfirmed")
        : t("detail.criteriaOptional"),
    state:
      live || inReview
        ? "done"
        : hasBank && gradingReady && !generating
          ? "current"
          : "upcoming",
  };
  const funding: Step = {
    id: "funding",
    detail: funded
      ? t("detail.slotsFunded")
      : posting?.status === "open"
        ? t("detail.fundToPublish")
        : live
          ? t("detail.neverFunded")
          : t("detail.afterApproval"),
    state: funded
      ? "done"
      : posting?.status === "open"
        ? "current"
        : "upcoming",
  };
  // Screening is the recruiter's work once candidates can apply: it runs while the posting takes
  // CVs and while approved candidates still interview, and it ends with the posting.
  const screening: Step = !posting
    ? { id: "screening", detail: t("detail.afterFunding"), state: "upcoming" }
    : posting.status === "closed"
      ? { id: "screening", detail: t("detail.closed"), state: "done" }
      : posting.status === "intake_closed"
        ? {
            id: "screening",
            detail: t("detail.intakeClosed"),
            state: "current",
          }
        : posting.status === "open"
          ? funded
            ? {
                id: "screening",
                detail: t("detail.takingApplications"),
                state: "current",
              }
            : {
                id: "screening",
                detail: t("detail.afterFunding"),
                state: "upcoming",
              }
          : {
              id: "screening",
              detail: t("detail.afterApprovalAndFunding"),
              state: "upcoming",
            };
  return [requirements, bank, evaluation, review, funding, screening];
}

const barClass: Record<StepState, string> = {
  done: "bg-emerald-500/80 dark:bg-emerald-400/80",
  current: "bg-rolecue-brand",
  upcoming: "bg-border",
  blocked: "bg-destructive",
};

const cardClass: Record<StepState, string> = {
  done: "border-transparent bg-transparent",
  current:
    "border-rolecue-brand/40 bg-rolecue-brand/[0.08] ring-1 ring-rolecue-brand/20",
  upcoming: "border-transparent bg-transparent opacity-85",
  blocked:
    "border-destructive/45 bg-destructive/[0.08] ring-1 ring-destructive/20",
};

const iconBadgeClass: Record<StepState, string> = {
  done: "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300",
  current: "bg-brand-primary text-brand-primary-foreground",
  upcoming: "bg-muted text-muted-foreground",
  blocked: "bg-destructive text-white",
};

// Where the posting is on its way to candidates.
export function PostingProgress({
  posting,
  generating = false,
  className,
}: {
  posting: ProgressPosting;
  generating?: boolean;
  className?: string;
}) {
  const t = useTranslations("recruiter.postings.progress");
  return (
    <TooltipProvider delayDuration={150}>
      <div
        className={cn(
          "rounded-xl border border-border/80 bg-card/70 p-2",
          className,
        )}
      >
        <ol
          aria-label={t("label")}
          className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-6"
        >
          {steps(posting, generating, t).map((step, index) => {
            const label = t(`step.${step.id}`);
            return (
              <Tooltip key={step.id}>
                <TooltipTrigger asChild>
                  <li
                    aria-current={step.state === "current" ? "step" : undefined}
                    title={step.detail}
                    className={cn(
                      "flex min-w-0 flex-col justify-center gap-2 rounded-lg border px-3 py-2.5 transition-colors duration-[var(--duration-fast)]",
                      cardClass[step.state],
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "block h-1 w-full rounded-full transition-colors duration-[var(--duration-fast)] ease-[var(--ease-smooth-out)]",
                        barClass[step.state],
                      )}
                    />
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden
                        className={cn(
                          "inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums",
                          iconBadgeClass[step.state],
                        )}
                      >
                        {step.state === "done" ? (
                          <Check className="size-3 stroke-[2.5]" />
                        ) : step.state === "blocked" ? (
                          <AlertTriangle className="size-3" />
                        ) : (
                          index + 1
                        )}
                      </span>
                      <span
                        className={cn(
                          "truncate text-[13px] leading-tight",
                          step.state === "current"
                            ? "font-semibold text-foreground"
                            : step.state === "blocked"
                              ? "font-semibold text-destructive"
                              : step.state === "done"
                                ? "font-medium text-foreground"
                                : "font-medium text-muted-foreground",
                        )}
                      >
                        {generating && step.id === "bank" ? (
                          <span className="t-shimmer" data-text={label}>
                            {label}
                          </span>
                        ) : (
                          label
                        )}
                        <span className="sr-only">
                          {step.state === "upcoming"
                            ? ""
                            : ` ${t(`state.${step.state}`)}`}
                        </span>
                      </span>
                    </div>
                  </li>
                </TooltipTrigger>
                <TooltipContent side="bottom">{step.detail}</TooltipContent>
              </Tooltip>
            );
          })}
        </ol>
      </div>
    </TooltipProvider>
  );
}
