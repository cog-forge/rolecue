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
  withdrawn: "bg-tone-peach-soft text-tone-peach ring-tone-peach/25",
  rejected: "bg-tone-rose-soft text-tone-rose ring-tone-rose/25",
  pending: "bg-tone-sun-soft text-tone-sun ring-tone-sun/25",
  approved: "bg-tone-sky-soft text-tone-sky ring-tone-sky/25",
  approved_unknown: "bg-tone-sky-soft text-tone-sky ring-tone-sky/25",
  open: "bg-tone-mint-soft text-tone-mint ring-tone-mint/25",
  intake_closed: "bg-tone-lilac-soft text-tone-lilac ring-tone-lilac/25",
  closed: "bg-muted text-muted-foreground ring-border",
};
export const postingStageDot: Record<PostingStage, string> = {
  draft: "bg-slate-500 dark:bg-slate-400",
  withdrawn: "bg-tone-peach",
  rejected: "bg-chart-5",
  pending: "bg-chart-3",
  approved: "bg-chart-1",
  approved_unknown: "bg-chart-1/70",
  open: "bg-chart-2",
  intake_closed: "bg-chart-4",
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
