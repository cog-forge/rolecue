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

// A calm tone per status; "Not selected" stays neutral rather than alarming.
const toneClass: Record<CandidateApplicationStatus, string> = {
  pending:
    "bg-brand-secondary text-brand-secondary-foreground ring-brand-primary/20",
  interview_eligible:
    "bg-amber-500/15 text-amber-900 ring-amber-600/25 dark:text-amber-200", // gate-ignore: semantic warning/action-needed status chip (UI-RULES §1b, §8)
  interviewed: "bg-muted text-foreground ring-border",
  approved:
    "bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink) ring-(--rolecue-status-on-ink)/25",
  rejected: "bg-muted text-muted-foreground ring-border",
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
