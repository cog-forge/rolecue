import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { ApplicationStatus as Status } from "../schemas/application-schema";

const toneClass: Record<Status, string> = {
  pending: "bg-tone-sky-soft text-tone-sky ring-tone-sky/25",
  interview_eligible: "bg-tone-sun-soft text-tone-sun ring-tone-sun/25",
  interviewed: "bg-tone-lilac-soft text-tone-lilac ring-tone-lilac/25",
  approved: "bg-tone-mint-soft text-tone-mint ring-tone-mint/25",
  rejected: "bg-tone-rose-soft text-tone-rose ring-tone-rose/25",
  withdrawn: "bg-muted text-muted-foreground ring-border",
};
const dotClass: Record<Status, string> = {
  pending: "bg-chart-1",
  interview_eligible: "bg-chart-3",
  interviewed: "bg-chart-4",
  approved: "bg-chart-2",
  rejected: "bg-chart-5",
  withdrawn: "bg-muted-foreground",
};

// Status is always text plus a dot, never colour alone (team design rule).
export function ApplicationStatus({
  status,
  className,
}: {
  status: Status;
  className?: string;
}) {
  const t = useTranslations("recruiter.applications.status");
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
        toneClass[status],
        className,
      )}
    >
      <span
        aria-hidden
        className={cn("size-1.5 shrink-0 rounded-full", dotClass[status])}
      />
      {t(status)}
    </span>
  );
}
