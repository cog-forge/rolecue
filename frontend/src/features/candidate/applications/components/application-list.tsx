"use client";
import { usePlaceName } from "@/features/locations/places";
import { ArrowButton } from "@/components/ui/arrow-button";
import { EmptyState } from "@/components/ui/empty-state";

import { ErrorState } from "@/components/ui/error-state";

import { useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Clock, Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  candidateApplicationKeys,
  listCandidateApplications,
} from "../api/applications";
import type { CandidateApplication } from "../schemas/candidate-application-schema";
import { isAccessDenied } from "../utils/api-error";
import { applicationHref } from "../utils/application-links";
import {
  formatSubmitted,
  isDeadlinePassed,
  timeLeftText,
} from "../utils/application-text";
import { useNow } from "../utils/use-now";
import {
  applicationsHref,
  filtersFrom,
  type ApplicationListFilters,
} from "../utils/list-filters";
import { ApplicationFilters } from "./application-filters";
import { ApplicationProgress } from "./application-progress";
import { CandidateApplicationStatusBadge } from "./application-status";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useTranslations } from "next-intl";

// Page numbers come from the URL so reload and back keep the page. Anything not a positive whole
// number falls back to the first page.
function pageFrom(value: string | null) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

// The Candidate's own Applications, filtered and ordered as the URL says.
export function CandidateApplicationList() {
  const t = useTranslations("candidate.applications");
  const user = useSessionUser();
  const cache = useQueryClient();
  const params = useSearchParams();
  const page = pageFrom(params.get("page"));
  const filters = filtersFrom(params);
  const now = useNow();
  // A new filter or order starts again at the first page.
  const apply = (next: ApplicationListFilters) =>
    window.history.replaceState(null, "", applicationsHref(next));

  const query = useQuery({
    queryKey: candidateApplicationKeys.list(user.id, page, filters),
    queryFn: ({ signal }) => listCandidateApplications(page, signal, filters),
    refetchOnMount: "always",
    retry: false,
    placeholderData: keepPreviousData,
  });
  const denied = isAccessDenied(query.error);
  useEffect(() => {
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);

  if (query.isPending) return <ListSkeleton label={t("list.loading")} />;

  if (denied)
    return (
      <ErrorState
        title={t("list.deniedTitle")}
        description={t("list.deniedBody")}
      ></ErrorState>
    );

  if (query.isError)
    return (
      <ErrorState
        title={t("list.errorTitle")}
        description={t("list.errorBody")}
        onRetry={() => void query.refetch()}
        retryLabel={t("actions.tryAgain")}
        isRetrying={query.isFetching}
      ></ErrorState>
    );

  const { items, total, page_size: pageSize } = query.data;
  const switching = query.isPlaceholderData;
  const firstRow = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastRow = Math.min(page * pageSize, total);

  if (items.length === 0 && page > 1)
    return (
      <EmptyState cue="think" title={t("list.pastEnd")} description="">
        <ArrowButton
          variant="outline"
          href={routes.applications}
          label={t("list.firstPage")}
        />
      </EmptyState>
    );

  const filtered = filters.statuses.length > 0;
  if (items.length === 0 && filtered && !switching)
    return (
      <div className="space-y-4">
        <ApplicationFilters filters={filters} total={0} onChange={apply} />
        <EmptyState
          icons={[Inbox]}
          cue="think"
          title={t("list.noMatchTitle")}
          description={t("list.noMatchBody")}
        >
          <Button
            type="button"
            className="h-11 cursor-pointer"
            onClick={() => apply({ ...filters, statuses: [] })}
          >
            {t("filters.showAll")}
          </Button>
        </EmptyState>
      </div>
    );

  if (items.length === 0 && !filtered)
    return (
      <EmptyState
        icons={[Inbox]}
        title={t("list.emptyTitle")}
        description={t("list.emptyBody")}
      >
        <ArrowButton href={routes.jobs} label={t("list.browse")} />
      </EmptyState>
    );

  return (
    <div className="space-y-4">
      <ApplicationFilters
        filters={filters}
        total={switching ? null : total}
        onChange={apply}
      />
      {switching ? (
        <ListSkeleton label={t("list.loading")} />
      ) : (
        <ul
          aria-label={t("list.listLabel")}
          className="divide-y rounded-2xl bg-card shadow-card ring-1 ring-border/70"
        >
          {items.map((application) => (
            <ApplicationItem
              key={application.id}
              application={application}
              now={now}
              showUpdated={filters.sort.startsWith("updated")}
            />
          ))}
        </ul>
      )}
      <nav
        aria-label={t("list.paginationLabel")}
        className="flex flex-wrap items-center justify-between gap-3 text-sm"
      >
        <p className="text-muted-foreground tabular-nums">
          {t("list.showing", { first: firstRow, last: lastRow, total })}
        </p>
        <div className="flex gap-2">
          <PageButton
            label={t("list.previous")}
            href={applicationsHref(filters, page - 1)}
            disabled={switching || page <= 1}
          />
          <PageButton
            label={t("list.next")}
            href={applicationsHref(filters, page + 1)}
            disabled={switching || lastRow >= total}
          />
        </div>
      </nav>
    </div>
  );
}

// Rows in the shape of the list, so nothing jumps when the data arrives.
function ListSkeleton({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="divide-y rounded-2xl bg-card shadow-card ring-1 ring-border/70"
    >
      {Array.from({ length: 4 }, (_, i) => (
        <div
          key={i}
          className="grid gap-4 p-4 sm:px-5 md:grid-cols-[minmax(0,1fr)_minmax(0,25rem)_auto] md:items-center md:gap-6"
        >
          <div className="space-y-2">
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-11 w-36 rounded-full" />
        </div>
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}

// One Application: where it stands, and the one thing to do next.
function ApplicationItem({
  application,
  now,
  showUpdated,
}: {
  application: CandidateApplication;
  now: number;
  showUpdated: boolean;
}) {
  const fmt = useFormatters();
  const t = useTranslations("candidate.applications");
  const {
    status,
    interview_deadline: deadline,
    reject_reason: reason,
  } = application;
  const placeName = usePlaceName();
  const where = [
    application.company_name,
    placeName(application.job_posting_location),
  ]
    .filter(Boolean)
    .join(" · ");
  const resuming = application.interview?.status === "in_progress";
  const passed =
    status === "interview_eligible" &&
    deadline !== null &&
    isDeadlinePassed(deadline, now);
  return (
    <li className="grid gap-4 p-4 transition-colors duration-(--duration-quick) first:rounded-t-2xl last:rounded-b-2xl hover:bg-muted/60 sm:px-5 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)_10.5rem] md:items-center md:gap-6">
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Link
            href={applicationHref(application.id)}
            className="cursor-pointer rounded-sm font-semibold underline-offset-4 outline-none [overflow-wrap:anywhere] hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {application.job_posting_title}
          </Link>
          <CandidateApplicationStatusBadge status={status} />
        </div>
        {where && (
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {where}
          </p>
        )}
        <p className="text-xs text-muted-foreground tabular-nums">
          {t.rich("list.submitted", {
            date: formatSubmitted(application.created_at, fmt),
            time: (chunks) => (
              <time dateTime={application.created_at}>{chunks}</time>
            ),
          })}
        </p>
        {showUpdated && application.updated_at && (
          <p className="text-xs text-muted-foreground tabular-nums">
            {t.rich("list.updated", {
              date: formatSubmitted(application.updated_at, fmt),
              time: (chunks) => (
                <time dateTime={application.updated_at}>{chunks}</time>
              ),
            })}
          </p>
        )}
        {status === "rejected" && reason && (
          <p className="rounded-lg bg-tone-rose-soft px-3 py-2 text-sm text-foreground [overflow-wrap:anywhere]">
            {t("list.recruiterNote", { reason })}
          </p>
        )}
      </div>
      <ApplicationProgress application={application} />
      <div className="flex flex-col gap-2.5 md:items-end">
        {application.can_start_interview && !passed ? (
          <>
            <ArrowButton
              href={`${routes.interviews.new.preflight}?applicationId=${encodeURIComponent(application.id)}`}
              aria-label={t(resuming ? "list.resumeAria" : "list.startAria", {
                title: application.job_posting_title,
              })}
              label={resuming ? t("actions.resume") : t("actions.start")}
            />
            {deadline && (
              <p className="inline-flex items-center gap-1 rounded-full bg-tone-sun-soft px-2.5 py-0.5 text-xs font-semibold text-tone-sun tabular-nums">
                <Clock className="size-3" aria-hidden />
                {timeLeftText(deadline, now, fmt)}
              </p>
            )}
          </>
        ) : (
          <ArrowButton
            variant="outline"
            href={applicationHref(application.id)}
            aria-label={t("list.viewAria", {
              title: application.job_posting_title,
            })}
            label={t("list.viewApplication")}
          />
        )}
      </div>
    </li>
  );
}

function PageButton({
  label,
  href,
  disabled,
}: {
  label: string;
  href: string;
  disabled: boolean;
}) {
  if (disabled)
    return (
      <Button variant="outline" className="h-11" disabled>
        {label}
      </Button>
    );
  return (
    <Button asChild variant="outline" className="h-11">
      <Link href={href}>{label}</Link>
    </Button>
  );
}
