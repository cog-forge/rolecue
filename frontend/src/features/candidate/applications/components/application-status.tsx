import { useTranslations } from "next-intl";
import {
  CalendarClock,
  CircleCheck,
  CircleX,
  ClipboardCheck,
  Clock,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { CandidateApplicationStatus } from "../schemas/candidate-application-schema";

// One tone per status, so no two states read the same: "Not selected" is a soft rose, never alarming red.
const toneClass: Record<CandidateApplicationStatus, string> = {
  pending:
    "bg-brand-secondary text-brand-secondary-foreground ring-brand-primary/20",
  interview_eligible:
    "bg-amber-500/15 text-amber-900 ring-amber-600/25 dark:text-amber-200", // gate-ignore: semantic warning/action-needed status chip (UI-RULES §1b, §8)
  interviewed:
    "bg-violet-500/15 text-violet-900 ring-violet-600/25 dark:text-violet-200", // gate-ignore: semantic status chip, distinct from every other state (UI-RULES §1b)
  approved:
    "bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink) ring-(--rolecue-status-on-ink)/25",
  rejected:
    "bg-rose-500/15 text-rose-900 ring-rose-600/25 dark:text-rose-200", // gate-ignore: semantic status chip, distinct from every other state (UI-RULES §1b)
};

const statusIcon: Record<CandidateApplicationStatus, LucideIcon> = {
  pending: Clock,
  interview_eligible: CalendarClock,
  interviewed: ClipboardCheck,
  approved: CircleCheck,
  rejected: CircleX,
};

// Status is always text plus an icon, never colour alone.
export function CandidateApplicationStatusBadge({
  status,
  className,
}: {
  status: CandidateApplicationStatus;
  className?: string;
}) {
  const t = useTranslations("candidate.applications.status");
  const Icon = statusIcon[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
        toneClass[status],
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {t(status)}
    </span>
  );
}
