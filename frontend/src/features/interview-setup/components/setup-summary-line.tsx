import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Bot } from "lucide-react";

type SummaryItem = { label: string; value: ReactNode };

export function SetupSummaryLine({
  title,
  profile,
  interviewer,
  details,
  editHref,
  editLabel,
  editAriaLabel,
  children,
}: {
  title: string;
  profile?: SummaryItem;
  // Without a label the section title says what this is.
  interviewer: { label?: string; value: ReactNode };
  details?: SummaryItem[];
  editHref?: string;
  editLabel?: string;
  editAriaLabel?: string;
  children?: ReactNode;
}) {
  const t = useTranslations("candidate.setup.readiness.summary");
  return (
    <div
      role="group"
      aria-label={title}
      className="min-w-0 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-4 sm:p-5"
    >
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 border-b">
        <h2 className="text-xl leading-tight font-bold">{title}</h2>
        {editHref && (
          <Link
            href={editHref}
            aria-label={editAriaLabel}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-2 text-sm font-medium text-rolecue-brand underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {editLabel}
          </Link>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 pt-3">
        {profile && (
          <div className="col-span-2 min-w-0 space-y-1 border-b pb-3">
            <dt className="text-xs text-muted-foreground">{profile.label}</dt>
            <dd className="font-semibold [overflow-wrap:anywhere]">
              {profile.value}
            </dd>
            {children && <dd className="pt-1">{children}</dd>}
          </div>
        )}
        <div className="col-span-2 min-w-0 space-y-1">
          {/* A term is still needed for the list to read correctly. */}
          <dt
            className={
              interviewer.label ? "text-xs text-muted-foreground" : "sr-only"
            }
          >
            {interviewer.label ?? title}
          </dt>
          <dd className="text-sm font-medium [overflow-wrap:anywhere]">
            {interviewer.value}
          </dd>
          <dd className="flex items-start gap-2 pt-1 text-sm font-medium text-rolecue-brand">
            <Bot className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t("aiInterviewer")}
          </dd>
        </div>
        {details?.map((item) => (
          <div key={item.label} className="min-w-0 space-y-1">
            <dt className="text-xs text-muted-foreground">{item.label}</dt>
            <dd className="text-sm font-medium [overflow-wrap:anywhere]">
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
