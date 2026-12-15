"use client";

import {
  CheckCircle2,
  CircleOff,
  CirclePause,
  Clock,
  History,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { PostingStatus as Status } from "../schemas/moderation-schema";

type AdminStage = Status | "resubmitted";

const toneClass: Record<AdminStage, string> = {
  pending:
    "bg-amber-500/12 text-amber-900 ring-amber-500/25 dark:text-amber-200", // gate-ignore: semantic warning chip
  resubmitted: "bg-primary/10 text-brand-primary-ink ring-primary/25",
  open: "bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink) ring-(--rolecue-cue-green)/25",
  intake_closed: "bg-secondary text-secondary-foreground ring-border",
  closed: "bg-muted text-muted-foreground ring-border",
  rejected: "bg-destructive/10 text-destructive ring-destructive/25",
};

const stageIcon: Record<AdminStage, LucideIcon> = {
  pending: Clock,
  resubmitted: History,
  open: CheckCircle2,
  intake_closed: CirclePause,
  closed: CircleOff,
  rejected: XCircle,
};

// Status is always text plus a semantic icon, never colour alone (team design rule).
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
  const Icon = stageIcon[stage];
  return (
    <span
      className={cn(
        "inline-flex min-h-6 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs leading-snug font-medium whitespace-nowrap ring-1 ring-inset",
        toneClass[stage],
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {t(stage)}
    </span>
  );
}
