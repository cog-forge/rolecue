"use client";
import { ErrorState } from "@/components/ui/error-state";

import { useId } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  AlertCircle,
  Briefcase,
  Calendar,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { Notice } from "@/features/recruiter/job-postings/components/notice";
import { useApplicationDetail } from "../utils/use-application-detail";
import {
  formatDeadline,
  formatSubmitted,
  isDeadlineMissed,
} from "../utils/application-dates";
import { Initials } from "./application-list";
import { ApplicationStatus } from "./application-status";
import { CvPreview } from "./cv-link";
import { InterviewResultLink } from "./interview-result-link";
import { ScreeningActions } from "./screening-actions";
import { useFormatters } from "@/lib/i18n/use-formatters";

const iconButton = "size-8 rounded-lg";

// The review side of the inbox shows the candidate, CV and screening actions.
export function ReviewPanel({
  postingId,
  applicationId,
  position,
  onPrevious,
  onNext,
  onDecided,
  caughtUp,
  onNextPage,
  onPreviousPage,
}: {
  postingId: string;
  applicationId: string;
  position: { index: number; count: number } | null;
  onPrevious?: () => void;
  onNext?: () => void;
  onDecided: (decision: "approved" | "rejected") => void;
  caughtUp: boolean | "page";
  onNextPage?: () => void;
  onPreviousPage?: () => void;
}) {
  const t = useTranslations("recruiter.applications");
  const tCommon = useTranslations("common");
  const fmt = useFormatters();
  const headingId = useId();
  const { query, denied, notFound } = useApplicationDetail(
    postingId,
    applicationId,
  );

  const navigation = (
    <div className="flex shrink-0 items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        className={iconButton}
        aria-label={t("panel.previous")}
        disabled={!onPrevious}
        onClick={onPrevious}
      >
        <ChevronLeft aria-hidden />
      </Button>
      {position && (
        <span className="min-w-12 text-center text-xs text-muted-foreground tabular-nums">
          {t("panel.position", {
            index: position.index + 1,
            count: position.count,
          })}
        </span>
      )}
      <Button
        variant="ghost"
        size="icon"
        className={iconButton}
        aria-label={t("panel.next")}
        disabled={!onNext}
        onClick={onNext}
      >
        <ChevronRight aria-hidden />
      </Button>
      <Button asChild variant="ghost" size="icon" className={iconButton}>
        <Link
          href={routes.recruiter.application(postingId, applicationId)}
          aria-label={t("panel.openOwnPageAria")}
          title={t("panel.openOwnPageTitle")}
        >
          <ExternalLink aria-hidden />
        </Link>
      </Button>
    </div>
  );

  if (notFound || denied || (query.isError && !query.data))
    return (
      <section className="space-y-4 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5">
        <div className="flex justify-end">{navigation}</div>
        <ErrorState
          variant="compact"
          title={
            notFound
              ? t("detail.notFoundTitle")
              : denied
                ? t("detail.deniedTitle")
                : t("detail.errorTitle")
          }
          description=""
          onRetry={
            !notFound && !denied ? () => void query.refetch() : undefined
          }
          isRetrying={query.isFetching}
          retryLabel={tCommon("actions.tryAgain")}
        />
      </section>
    );

  if (query.isPending)
    return (
      <section
        role="status"
        className="space-y-4 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5"
      >
        <div className="flex items-center gap-3">
          <Skeleton className="size-9 rounded-full" />
          <Skeleton className="h-6 w-1/2 rounded-md" />
        </div>
        <Skeleton className="h-16 rounded-lg" />
        <Skeleton className="h-96 rounded-lg" />
        <span className="sr-only">{t("detail.loading")}</span>
      </section>
    );

  const application = query.data;
  const { candidate, job_posting: posting } = application;
  const missed = isDeadlineMissed(application);
  const shownStatus = missed ? "rejected" : application.status;
  const reasonText =
    application.reject_reason ??
    (missed ? t("facts.deadlinePassedReason") : null);
  const waitingForInterview =
    application.status === "interview_eligible" &&
    application.interview_eligible;

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-4 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5"
    >
      {/* ATS Sticky-style Candidate Header + Status + Quick Nav */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <Initials name={candidate.name} />
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id={headingId}
                className="text-lg leading-tight font-bold [overflow-wrap:anywhere]"
              >
                {candidate.name}
              </h2>
              <ApplicationStatus status={shownStatus} />
            </div>
            <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {candidate.email}
            </p>
          </div>
        </div>
        {navigation}
      </div>

      {/* Compact 1-Row Metadata Strip (Ashby / Lever style — keeps CV & actions above the fold) */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg bg-muted/35 px-3.5 py-2.5 text-xs text-muted-foreground">
        <Link
          href={routes.recruiter.jobPosting(postingId)}
          className="inline-flex items-center gap-1.5 font-semibold text-foreground underline-offset-4 hover:underline"
        >
          <Briefcase
            className="size-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
          {posting.title}
        </Link>
        <span aria-hidden className="text-border">
          ·
        </span>
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <Calendar className="size-3.5 shrink-0" aria-hidden />
          <time
            dateTime={application.submitted_at}
            title={application.submitted_at}
          >
            {formatSubmitted(application.submitted_at, fmt)}
          </time>
        </span>
        <span aria-hidden className="text-border">
          ·
        </span>
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <Users className="size-3.5 shrink-0" aria-hidden />
          {posting.interview_slot === null
            ? t("panel.slotsNotFunded")
            : t("panel.slotsApproved", {
                approvals: posting.cv_approvals,
                slots: posting.interview_slot,
              })}
        </span>
        {application.interview_deadline && (
          <>
            <span aria-hidden className="text-border">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-tone-sun tabular-nums">
              <CalendarClock className="size-3.5 shrink-0" aria-hidden />
              {waitingForInterview
                ? t("facts.completeBy")
                : t("facts.interviewDeadline")}
              :{" "}
              <time
                dateTime={application.interview_deadline}
                title={application.interview_deadline}
              >
                {formatDeadline(application.interview_deadline, fmt)}
              </time>
            </span>
          </>
        )}
      </div>

      {reasonText && (
        <div className="flex items-start gap-2 rounded-lg border border-tone-rose/25 bg-tone-rose-soft px-3.5 py-2.5 text-xs text-tone-rose">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <p className="[overflow-wrap:anywhere]">
            <span className="font-semibold">{t("facts.rejectReason")}: </span>
            {reasonText}
          </p>
        </div>
      )}

      {caughtUp === true && (
        <Notice tone="info" title={t("panel.caughtUpTitle")}>
          <p className="text-muted-foreground">{t("panel.caughtUpBody")}</p>
        </Notice>
      )}
      {caughtUp === "page" && (
        <Notice tone="info" title={t("panel.pageDoneTitle")}>
          <p className="text-muted-foreground">{t("panel.pageDoneBody")}</p>
          {(onNextPage || onPreviousPage) && (
            <div className="mt-2 flex flex-wrap gap-2">
              {onNextPage && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="bg-card"
                  onClick={onNextPage}
                >
                  {t("panel.goToNextPage")}
                </Button>
              )}
              {onPreviousPage && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="bg-card"
                  onClick={onPreviousPage}
                >
                  {t("panel.goToPreviousPage")}
                </Button>
              )}
            </div>
          )}
        </Notice>
      )}

      <ScreeningActions
        postingId={postingId}
        applicationId={applicationId}
        application={application}
        layout="inline"
        onDecided={onDecided}
      />

      {waitingForInterview && (
        <p className="text-sm text-muted-foreground">{t("panel.cleared")}</p>
      )}

      <InterviewResultLink application={application} />

      <section aria-label={t("detail.cvHeading")} className="border-t pt-3">
        <CvPreview
          key={applicationId}
          heading={t("detail.cvHeading")}
          postingId={postingId}
          applicationId={applicationId}
          cv={application.cv}
          candidateName={candidate.name}
        />
      </section>
    </section>
  );
}
