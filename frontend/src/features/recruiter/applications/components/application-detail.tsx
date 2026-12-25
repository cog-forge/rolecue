"use client";
import { ErrorState } from "@/components/ui/error-state";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Lock, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { Notice } from "@/features/recruiter/job-postings/components/notice";
import { PageHeader } from "@/components/layout/page-header";
import { cn } from "@/lib/utils";
import { useApplicationDetail } from "../utils/use-application-detail";
import {
  defaultApplicationFilters,
  inboxHref,
} from "../utils/application-filters";
import {
  formatDeadline,
  formatSubmitted,
  isDeadlineMissed,
} from "../utils/application-dates";
import type { ApplicationDetail as ApplicationDetailRecord } from "../schemas/application-detail-schema";
import { ApplicationStatus } from "./application-status";
import { CvPreview } from "./cv-link";
import { InterviewResultLink } from "./interview-result-link";
import { ScreeningActions } from "./screening-actions";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useBreadcrumbLabel } from "@/components/layout/breadcrumb-labels";

// The label follows the list's wording: an eligible Application shows the time left to interview.
// A missed deadline is shown as rejected, so its deadline is labelled as the former deadline.
function isWaitingForInterview(application: ApplicationDetailRecord) {
  return (
    application.status === "interview_eligible" &&
    application.interview_eligible
  );
}

// One Recruiter's Application: the Candidate, the status and CV, and the CV screening decision.
export function ApplicationDetail({
  postingId,
  applicationId,
}: {
  postingId: string;
  applicationId: string;
}) {
  const t = useTranslations("recruiter.applications");
  const tCommon = useTranslations("common");
  const fmt = useFormatters();
  const { query, denied, notFound } = useApplicationDetail(
    postingId,
    applicationId,
  );
  useBreadcrumbLabel(postingId, query.data?.job_posting.title);
  useBreadcrumbLabel(applicationId, query.data?.candidate.name);

  if (notFound)
    return (
      <section className="mx-auto w-full max-w-4xl space-y-6">
        <Notice role="alert" tone="locked" title={t("detail.notFoundTitle")}>
          <p className="text-muted-foreground">{t("detail.notFoundBody")}</p>
          <Button asChild variant="outline" className="mt-2 h-11 bg-background">
            <Link href={routes.recruiter.applications}>
              {t("detail.backToReceived")}
            </Link>
          </Button>
        </Notice>
      </section>
    );
  if (denied)
    return (
      <section className="mx-auto w-full max-w-4xl space-y-6">
        <Notice role="alert" tone="locked" title={t("detail.deniedTitle")}>
          <p className="text-muted-foreground">{t("detail.deniedBody")}</p>
        </Notice>
      </section>
    );
  // A failed background refetch keeps the loaded Application and its decision controls on screen.
  if (query.isError && !query.data)
    return (
      <section className="mx-auto w-full max-w-4xl space-y-6">
        <ErrorState
          variant="compact"
          title={t("detail.errorTitle")}
          description={tCommon("messages.tryAgainLater")}
          onRetry={() => void query.refetch()}
          isRetrying={query.isFetching}
          retryLabel={tCommon("actions.tryAgain")}
          backHref={routes.recruiter.applications}
        />
      </section>
    );

  // Back goes to the review inbox, narrowed to this posting with this Application open.
  const back = {
    href: inboxHref(
      { ...defaultApplicationFilters, posting: postingId },
      applicationId,
    ),
    label: t("detail.back"),
  };

  if (query.isPending)
    return (
      <section className="mx-auto w-full max-w-6xl space-y-6">
        <PageHeader
          back={back}
          title={<Skeleton className="h-8 w-2/3 rounded-md" />}
        />
        <div
          role="status"
          className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(20rem,1fr)]"
        >
          <Skeleton className="order-2 min-h-[70dvh] rounded-xl lg:order-1" />
          <div className="order-1 space-y-4 lg:order-2">
            <Skeleton className="h-44 rounded-xl" />
            <Skeleton className="h-36 rounded-xl" />
          </div>
          <span className="sr-only">{t("detail.loading")}</span>
        </div>
      </section>
    );

  const application = query.data;
  if (!application) return null;
  const { candidate, job_posting: posting } = application;
  const missed = isDeadlineMissed(application);
  const shownStatus = missed ? "rejected" : application.status;
  const reasonText =
    application.reject_reason ??
    (missed ? t("facts.deadlinePassedReason") : null);
  const hasStickyBar =
    application.status === "pending" && posting.status === "open";
  const finalLocked =
    application.status === "interviewed" &&
    !!application.final_review &&
    !application.final_review.can_decide;
  const finalOpensAt = application.final_review?.opens_at ?? null;
  return (
    <section
      className={cn(
        "mx-auto w-full max-w-6xl space-y-6",
        hasStickyBar && "max-lg:pb-28",
      )}
    >
      <PageHeader
        back={back}
        title={candidate.name}
        meta={<span>{t("detail.appliedFor", { title: posting.title })}</span>}
      />

      <div
        data-testid="application-detail-layout"
        className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(20rem,1fr)]"
      >
        <Card className="order-2 min-w-0 lg:order-1 lg:min-h-[70dvh]">
          <CardHeader>
            <CardTitle>
              <h2>{t("detail.cvHeading")}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <CvPreview
              key={applicationId}
              postingId={postingId}
              applicationId={applicationId}
              cv={application.cv}
              candidateName={candidate.name}
            />
          </CardContent>
        </Card>

        <div className="order-1 space-y-6 lg:sticky lg:top-header-4 lg:order-2">
          {/* The decision comes first in this column: with the CV beside it, both are visible on a 1280x800 screen without scrolling. */}
          <ScreeningActions
            postingId={postingId}
            applicationId={applicationId}
            application={application}
            stickyMobile
          />

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("detail.candidateHeading")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-1">
                <div className="min-w-0">
                  <dt className="text-muted-foreground">{t("facts.email")}</dt>
                  <dd className="font-medium [overflow-wrap:anywhere]">
                    {candidate.email}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted-foreground">
                    {t("facts.jobPosting")}
                  </dt>
                  <dd className="font-medium [overflow-wrap:anywhere]">
                    <Link
                      href={routes.recruiter.jobPosting(postingId)}
                      className="rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      {posting.title}
                    </Link>
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("detail.applicationHeading")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-1">
                <div>
                  <dt className="text-muted-foreground">{t("facts.status")}</dt>
                  <dd className="mt-1">
                    <ApplicationStatus status={shownStatus} />
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    {t("facts.submitted")}
                  </dt>
                  <dd className="font-medium tabular-nums">
                    <time
                      dateTime={application.submitted_at}
                      title={application.submitted_at}
                    >
                      {formatSubmitted(application.submitted_at, fmt)}
                    </time>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    {t("facts.interviewSlots")}
                  </dt>
                  <dd className="mt-1 inline-flex items-center gap-1.5 font-medium tabular-nums">
                    <Users
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                    {posting.interview_slot === null
                      ? t("panel.slotsNotFunded")
                      : t("panel.slotsApproved", {
                          approvals: posting.cv_approvals,
                          slots: posting.interview_slot,
                        })}
                  </dd>
                </div>
                {application.interview_deadline && (
                  <div>
                    <dt className="text-muted-foreground">
                      {isWaitingForInterview(application)
                        ? t("facts.completeBy")
                        : t("facts.interviewDeadline")}
                    </dt>
                    <dd className="font-medium tabular-nums">
                      <time
                        dateTime={application.interview_deadline}
                        title={application.interview_deadline}
                      >
                        {formatDeadline(application.interview_deadline, fmt)}
                      </time>
                    </dd>
                  </div>
                )}
                {reasonText && (
                  <div className="space-y-1.5 rounded-xl border border-destructive/35 bg-destructive/[0.06] p-3.5 sm:col-span-2 lg:col-span-1">
                    <dt className="text-xs font-semibold tracking-wide text-destructive uppercase">
                      {t("facts.rejectReason")}
                    </dt>
                    <dd className="border-l-2 border-destructive pl-3 text-sm leading-relaxed font-medium text-foreground [overflow-wrap:anywhere]">
                      {reasonText}
                    </dd>
                  </div>
                )}
              </dl>
            </CardContent>
          </Card>

          {finalLocked && (
            <div
              data-testid="final-review-lock"
              className="flex gap-3 rounded-xl border border-border bg-muted/60 px-4 py-3 text-sm leading-relaxed"
            >
              <Lock
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                <p className="font-semibold">{t("final.lockedTitle")}</p>
                <p className="text-muted-foreground">
                  {finalOpensAt
                    ? t("final.lockedOpensAt", {
                        date: formatDeadline(finalOpensAt, fmt),
                      })
                    : t("final.lockedNoDate")}
                </p>
              </div>
            </div>
          )}

          <InterviewResultLink application={application} />
        </div>
      </div>
    </section>
  );
}
