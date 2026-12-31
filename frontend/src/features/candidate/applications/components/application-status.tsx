import { useTranslations } from "next-intl";
import {
  CalendarClock,
  CircleCheck,
  CircleX,
  LogOut,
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
  interview_eligible: "bg-tone-sun-soft text-tone-sun ring-tone-sun/25", // gate-ignore: semantic warning/action-needed status chip (UI-RULES §1b, §8)
  interviewed: "bg-tone-lilac-soft text-tone-lilac ring-tone-lilac/25", // gate-ignore: semantic status chip, distinct from every other state (UI-RULES §1b)
  approved:
    "bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink) ring-(--rolecue-status-on-ink)/25",
  rejected: "bg-tone-rose-soft text-tone-rose ring-tone-rose/25", // gate-ignore: semantic status chip, distinct from every other state (UI-RULES §1b)
  withdrawn: "bg-muted text-muted-foreground ring-border",
};

const statusIcon: Record<CandidateApplicationStatus, LucideIcon> = {
  pending: Clock,
  interview_eligible: CalendarClock,
  interviewed: ClipboardCheck,
  approved: CircleCheck,
  rejected: CircleX,
  withdrawn: LogOut,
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
