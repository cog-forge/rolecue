"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft, ChevronRight, FileText } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { applicationKeys, listOwnApplications } from "../api/applications";
import { interviewResultHref } from "../utils/application-filters";
import { useApplicationDetail } from "../utils/use-application-detail";
import {
  ApplicationResults,
  ApplicationToolbar,
  useApplicationPage,
} from "./application-list";
import { ApplicationStatus } from "./application-status";
import { FinalDecision } from "./final-decision";
import { HiringAdvice } from "./hiring-advice";
import { CandidateQuestions } from "@/features/recruiter/knowledge/components/candidate-questions";
import { InterviewResult } from "./interview-result";
import { InterviewEvidence } from "./interview-evidence";
import { useBreadcrumbLabel } from "@/components/layout/breadcrumb-labels";

export function InterviewResults({
  sectionTabs,
}: {
  sectionTabs?: React.ReactNode;
} = {}) {
  const t = useTranslations("recruiter.applications.results");
  const { filters } = useApplicationPage(undefined, true);

  return (
    <section className="mx-auto w-full max-w-5xl space-y-6">
      <PageHeader
        back={
          filters.posting
            ? {
                href: routes.recruiter.jobPosting(filters.posting),
                label: "Back to job posting",
              }
            : undefined
        }
        title={t("title")}
        tabs={sectionTabs}
      />
      <div className="rounded-xl border border-rolecue-brand/15 bg-rolecue-brand/5 p-4">
        <ApplicationToolbar interviewResults />
      </div>
      <ApplicationResults interviewResults />
    </section>
  );
}

export function InterviewResultDetail({
  postingId,
  applicationId,
}: {
  postingId: string;
  applicationId: string;
}) {
  const t = useTranslations("recruiter.applications");
  const { query, refresh, denied, notFound } = useApplicationDetail(
    postingId,
    applicationId,
    { pollWhilePending: true },
  );
  const resultsPage = useApplicationPage(undefined, true);
  const { filters, href } = resultsPage;
  const back = { href: href(filters), label: t("results.backToResults") };
  const application = query.data;
  useBreadcrumbLabel(postingId, application?.job_posting.title);
  useBreadcrumbLabel(applicationId, application?.candidate.name);

  if (notFound || denied || (query.isError && !application)) {
    return (
      <section className="mx-auto w-full max-w-5xl space-y-6">
        <PageHeader back={back} title={t("results.title")} />
        <ErrorState
          variant="compact"
          title={
            notFound
              ? t("detail.notFoundTitle")
              : denied
                ? t("detail.deniedTitle")
                : t("detail.errorTitle")
          }
          onRetry={notFound || denied ? undefined : () => void query.refetch()}
          isRetrying={query.isFetching}
        />
      </section>
    );
  }

  if (!application) {
    return (
      <section className="mx-auto w-full max-w-5xl space-y-6">
        <PageHeader back={back} title={t("results.title")} />
        <div role="status">
          <Skeleton className="h-64 rounded-xl" />
          <span className="sr-only">{t("detail.loading")}</span>
        </div>
      </section>
    );
  }

  const { candidate, interview, status, job_posting: posting } = application;
  return (
    <section className="mx-auto w-full max-w-6xl space-y-6">
      <PageHeader
        back={back}
        title={candidate.name}
        className="border-b pb-5"
        meta={
          <>
            <Link
              href={routes.recruiter.jobPosting(postingId)}
              className="text-rolecue-brand underline-offset-4 hover:underline"
            >
              {posting.title}
            </Link>
            <ApplicationStatus status={status} />
          </>
        }
        actions={
          <ResultNavigation
            applicationId={applicationId}
            resultsPage={resultsPage}
          />
        }
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
        {interview?.completed_at && (
          <InterviewResult
            interview={interview}
            onRefresh={() => void refresh()}
            isRefreshing={query.isFetching}
          />
        )}
        <div className="min-w-0 space-y-4">
          {application.reject_reason && (
            <div
              data-testid="result-reject-reason"
              className="flex items-start gap-2.5 rounded-xl border border-destructive/35 bg-destructive/[0.06] p-4 text-sm"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0 text-destructive"
                aria-hidden
              />
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-semibold tracking-wide text-destructive uppercase">
                  {t("facts.rejectReason")}
                </p>
                <p className="leading-relaxed font-medium text-foreground [overflow-wrap:anywhere]">
                  {application.reject_reason}
                </p>
              </div>
            </div>
          )}
          {(status === "interviewed" ||
            status === "approved" ||
            status === "rejected") && (
            <>
              <FinalDecision
                postingId={postingId}
                applicationId={applicationId}
                application={application}
                onRefresh={() => void refresh()}
                isRefreshing={query.isFetching}
              />
              <HiringAdvice
                postingId={postingId}
                applicationId={applicationId}
                interview={interview ?? null}
                readOnly={status !== "interviewed"}
              />
            </>
          )}
          {interview?.completed_at && (
            <CandidateQuestions
              postingId={postingId}
              applicationId={applicationId}
            />
          )}
          <Button asChild variant="outline" className="h-11">
            <Link href={routes.recruiter.application(postingId, applicationId)}>
              <FileText aria-hidden />
              {t("results.openApplication")}
            </Link>
          </Button>
        </div>
      </div>
      {interview?.completed_at ? (
        <InterviewEvidence
          postingId={postingId}
          applicationId={applicationId}
          interview={interview}
          onRefresh={() => void refresh()}
          isRefreshing={query.isFetching}
        />
      ) : (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          {t("results.noResult")}
        </p>
      )}
    </section>
  );
}

function ResultNavigation({
  applicationId,
  resultsPage,
}: {
  applicationId: string;
  resultsPage: ReturnType<typeof useApplicationPage>;
}) {
  const t = useTranslations("recruiter.applications");
  const user = useSessionUser();
  const { filters, query } = resultsPage;
  const data =
    query.isPlaceholderData || query.isError ? undefined : query.data;
  const index =
    data?.items.findIndex((item) => item.id === applicationId) ?? -1;
  // Keep the position when a decision removes this candidate from the current filter.
  const [lastIndex, setLastIndex] = useState(-1);
  if (index >= 0 && index !== lastIndex) setLastIndex(index);
  const previousIndex = (index >= 0 ? index : lastIndex) - 1;
  const nextIndex = index >= 0 ? index + 1 : lastIndex;
  const previous =
    data && previousIndex >= 0 ? data.items[previousIndex] : undefined;
  const next = data && nextIndex >= 0 ? data.items[nextIndex] : undefined;
  const atPreviousPage = Boolean(
    data && lastIndex === 0 && index <= 0 && filters.page > 1,
  );
  const atNextPage = Boolean(
    data &&
    nextIndex >= data.items.length &&
    data.pagination.offset + data.items.length < data.pagination.total,
  );
  const adjacentFilters = {
    ...filters,
    page: filters.page + (atPreviousPage ? -1 : 1),
  };
  const adjacent = useQuery({
    queryKey: applicationKeys.own(user.id, adjacentFilters),
    queryFn: ({ signal }) => listOwnApplications(adjacentFilters, signal),
    enabled: atPreviousPage || atNextPage,
    retry: false,
  });
  const previousPageItem = atPreviousPage
    ? adjacent.data?.items.at(-1)
    : undefined;
  const nextPageItem =
    atNextPage && !atPreviousPage ? adjacent.data?.items[0] : undefined;
  const previousHref = previous
    ? interviewResultHref(previous.job_posting_id, previous.id, filters)
    : previousPageItem
      ? interviewResultHref(
          previousPageItem.job_posting_id,
          previousPageItem.id,
          adjacentFilters,
        )
      : null;
  const nextHref = next
    ? interviewResultHref(next.job_posting_id, next.id, filters)
    : nextPageItem
      ? interviewResultHref(
          nextPageItem.job_posting_id,
          nextPageItem.id,
          adjacentFilters,
        )
      : null;

  if (!data || lastIndex < 0) return null;

  return (
    <nav
      aria-label={t("results.navigation")}
      className="flex items-center gap-2"
    >
      <NavigationLink
        href={previousHref}
        label={t("panel.previous")}
        direction="previous"
      />
      {index >= 0 && (
        <span className="text-xs text-muted-foreground tabular-nums">
          {t("panel.position", {
            index: data.pagination.offset + index + 1,
            count: data.pagination.total,
          })}
        </span>
      )}
      <NavigationLink
        href={nextHref}
        label={t("panel.next")}
        direction="next"
      />
    </nav>
  );
}

function NavigationLink({
  href,
  label,
  direction,
}: {
  href: string | null;
  label: string;
  direction: "previous" | "next";
}) {
  const Icon = direction === "previous" ? ChevronLeft : ChevronRight;
  return href ? (
    <Button asChild variant="outline" size="icon" className="size-11">
      <Link href={href} aria-label={label} title={label} prefetch={false}>
        <Icon aria-hidden />
      </Link>
    </Button>
  ) : (
    <Button
      variant="outline"
      size="icon"
      className="size-11"
      aria-label={label}
      disabled
    >
      <Icon aria-hidden />
    </Button>
  );
}
