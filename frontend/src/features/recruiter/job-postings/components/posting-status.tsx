import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { PostingStatus as Status } from "../schemas/job-posting-schema";

// Recruiter 7-status lifecycle model (0 overlapping colors, 1-to-1 match across Filter <-> Badge <-> CTA):
// 1. draft (pending & !review_submitted) -> slate
// 2. rejected (Needs revision)           -> rose
// 3. pending (In review)                 -> amber
// 4. approved (Needs funding)            -> sky
// 5. open (Live)                         -> emerald
// 6. intake_closed (Applications closed) -> violet
// 7. closed (Closed)                     -> muted
export type PostingStage =
  | "draft"
  | "withdrawn"
  | "rejected"
  | "pending"
  | "approved"
  | "approved_unknown"
  | "open"
  | "intake_closed"
  | "closed";

const toneClass: Record<PostingStage, string> = {
  draft:
    "bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-500/15 dark:text-slate-200",
  withdrawn:
    "bg-orange-50 text-orange-900 ring-orange-600/25 dark:bg-orange-500/15 dark:text-orange-200",
  rejected:
    "bg-rose-50 text-rose-800 ring-rose-600/20 dark:bg-rose-500/15 dark:text-rose-200",
  pending:
    "bg-amber-50 text-amber-900 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-200",
  approved:
    "bg-sky-50 text-sky-900 ring-sky-600/20 dark:bg-sky-500/15 dark:text-sky-200",
  approved_unknown:
    "bg-sky-50/70 text-sky-900 ring-sky-600/15 dark:bg-sky-500/10 dark:text-sky-200",
  open: "bg-emerald-50 text-emerald-900 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-200",
  intake_closed:
    "bg-violet-50 text-violet-900 ring-violet-600/20 dark:bg-violet-500/15 dark:text-violet-200",
  closed: "bg-muted text-muted-foreground ring-border",
};
export const postingStageDot: Record<PostingStage, string> = {
  draft: "bg-slate-500 dark:bg-slate-400",
  withdrawn: "bg-orange-500 dark:bg-orange-400",
  rejected: "bg-rose-600 dark:bg-rose-400",
  pending: "bg-amber-500",
  approved: "bg-sky-600 dark:bg-sky-400",
  approved_unknown: "bg-sky-500/70 dark:bg-sky-400/70",
  open: "bg-emerald-600 dark:bg-emerald-400",
  intake_closed: "bg-violet-600 dark:bg-violet-400",
  closed: "bg-muted-foreground/60",
};

export function postingStageOf(
  status: Status,
  submitted: boolean,
  interviewSlot?: number | null,
  reviewWithdrawnAt?: string | null,
): PostingStage {
  if (status === "open" && interviewSlot === undefined)
    return "approved_unknown";
  if (status === "open" && interviewSlot === null) return "approved";
  if (status === "pending" && !submitted)
    return reviewWithdrawnAt ? "withdrawn" : "draft";
  return status;
}

// Status is always text plus a dot, never colour alone (team design rule).
export function PostingStatus({
  status,
  className,
  reviewSubmitted,
  reviewWithdrawnAt,
  interviewSlot,
}: {
  status: Status;
  className?: string;
  questionBankReady?: boolean;
  reviewSubmitted: boolean;
  reviewWithdrawnAt?: string | null;
  interviewSlot?: number | null;
}) {
  const t = useTranslations("recruiter.postings.status");
  const stage = postingStageOf(
    status,
    reviewSubmitted,
    interviewSlot,
    reviewWithdrawnAt,
  );
  return (
    <span
      className={cn(
        "inline-flex min-h-6 max-w-full flex-none items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs leading-snug font-medium ring-1 ring-inset",
        toneClass[stage],
        className,
      )}
    >
      <span
        aria-hidden
        className={cn("size-1.5 shrink-0 rounded-full", postingStageDot[stage])}
      />
      {t(stage)}
    </span>
  );
}
