import { useTranslations } from "next-intl";
import { StepBar, type StepState } from "@/components/ui/step-bar";
import { routes } from "@/config/routes";
import type { PostingStatus } from "../schemas/job-posting-schema";
import { postingInboxHref } from "../utils/posting-guidance";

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
  // A bank short of the number of questions the posting asks for is not finished.
  const target = posting?.target_question_count ?? null;
  const bankComplete =
    hasBank && gradingReady && (target === null || count >= target);
  const readyToSubmit = bankComplete && !coverageBlocked;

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
          state: bankComplete ? "done" : "current",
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
        : bankComplete && !generating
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

// Where the posting is on its way to candidates. Each step that has a page of its own opens it.
export function PostingProgress({
  posting,
  postingId,
  generating = false,
  className,
}: {
  posting: ProgressPosting;
  /** Leave out before the posting is saved: there is nothing to open yet. */
  postingId?: string;
  generating?: boolean;
  className?: string;
}) {
  const t = useTranslations("recruiter.postings.progress");
  const pages: Partial<Record<StepId, string>> = postingId
    ? {
        requirements: routes.recruiter.jobPosting(postingId),
        bank: routes.recruiter.jobPostingQuestions(postingId),
        evaluation: routes.recruiter.jobPostingEvaluation(postingId),
        screening: postingInboxHref(postingId),
      }
    : {};
  return (
    <StepBar
      label={t("label")}
      className={className}
      steps={steps(posting, generating, t).map((step) => {
        const label = t(`step.${step.id}`);
        return {
          ...step,
          label,
          content:
            generating && step.id === "bank" ? (
              <span className="t-shimmer" data-text={label}>
                {label}
              </span>
            ) : undefined,
          href: step.state === "upcoming" ? undefined : pages[step.id],
        };
      })}
    />
  );
}
