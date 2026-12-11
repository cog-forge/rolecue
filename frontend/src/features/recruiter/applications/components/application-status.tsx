import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { ApplicationStatus as Status } from "../schemas/application-schema";

const toneClass: Record<Status, string> = {
  pending:
    "bg-sky-500/12 text-sky-700 ring-sky-500/25 dark:bg-sky-400/15 dark:text-sky-300",
  interview_eligible:
    "bg-amber-500/12 text-amber-800 ring-amber-500/25 dark:bg-amber-400/15 dark:text-amber-300",
  interviewed:
    "bg-indigo-500/12 text-indigo-700 ring-indigo-500/25 dark:bg-indigo-400/15 dark:text-indigo-300",
  approved:
    "bg-emerald-500/12 text-emerald-800 ring-emerald-500/25 dark:bg-emerald-400/15 dark:text-emerald-300",
  rejected:
    "bg-rose-500/12 text-rose-700 ring-rose-500/25 dark:bg-rose-400/15 dark:text-rose-300",
};
const dotClass: Record<Status, string> = {
  pending: "bg-sky-500 dark:bg-sky-400",
  interview_eligible: "bg-amber-500 dark:bg-amber-400",
  interviewed: "bg-indigo-500 dark:bg-indigo-400",
  approved: "bg-emerald-500 dark:bg-emerald-400",
  rejected: "bg-rose-500 dark:bg-rose-400",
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
