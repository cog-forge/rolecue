"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { PostingStatus as Status } from "../schemas/moderation-schema";

type AdminStage = Status | "resubmitted";

const toneClass: Record<AdminStage, string> = {
  pending:
    "bg-amber-50 text-amber-900 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-200",
  resubmitted:
    "bg-indigo-50 text-indigo-900 ring-indigo-600/20 dark:bg-indigo-500/15 dark:text-indigo-200",
  open: "bg-emerald-50 text-emerald-900 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-200",
  intake_closed:
    "bg-violet-50 text-violet-900 ring-violet-600/20 dark:bg-violet-500/15 dark:text-violet-200",
  closed: "bg-muted text-muted-foreground ring-border",
  rejected:
    "bg-rose-50 text-rose-800 ring-rose-600/20 dark:bg-rose-500/15 dark:text-rose-200",
};

const dotClass: Record<AdminStage, string> = {
  pending: "bg-amber-500",
  resubmitted: "bg-indigo-600 dark:bg-indigo-400",
  open: "bg-emerald-600 dark:bg-emerald-400",
  intake_closed: "bg-violet-600 dark:bg-violet-400",
  closed: "bg-muted-foreground/60",
  rejected: "bg-rose-600 dark:bg-rose-400",
};

// Status is always text plus a dot, never colour alone (team design rule).
export function PostingStatus({
  status,
  isResubmission,
  className,
}: {
  status: Status;
  isResubmission?: boolean;
  className?: string;
}) {
  const t = useTranslations("admin.moderation.status");
  const stage: AdminStage =
    status === "pending" && isResubmission ? "resubmitted" : status;
  return (
    <span
      className={cn(
        "inline-flex min-h-6 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs leading-snug font-medium whitespace-nowrap ring-1 ring-inset",
        toneClass[stage],
        className,
      )}
    >
      <span
        aria-hidden
        className={cn("size-1.5 shrink-0 rounded-full", dotClass[stage])}
      />
      {t(stage)}
    </span>
  );
}
