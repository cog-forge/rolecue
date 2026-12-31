"use client";
import { usePlaceName } from "@/features/locations/places";
import { ArrowButton } from "@/components/ui/arrow-button";
import { ErrorState } from "@/components/ui/error-state";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Clock, Info } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  candidateApplicationKeys,
  getCandidateApplication,
} from "../api/applications";
import type { CandidateApplication } from "../schemas/candidate-application-schema";
import { apiError, isAccessDenied } from "../utils/api-error";
import {
  formatDeadline,
  formatSubmitted,
  isDeadlinePassed,
  timeLeftText,
} from "../utils/application-text";
import { useNow } from "../utils/use-now";
import { CompanyInterviewer } from "./company-interviewer";
import { ApplicationProgress } from "./application-progress";
import { CandidateApplicationStatusBadge } from "./application-status";
import { WithdrawApplication } from "./withdraw-application";
import { PostingContent } from "./posting-content";
import { MyCv } from "./my-cv";
import { ShortWindowNotice } from "./short-window-notice";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useTranslations } from "next-intl";
import { useBreadcrumbLabel } from "@/components/layout/breadcrumb-labels";
import { PageHeader } from "@/components/layout/page-header";
import { Cue } from "@/components/cue/cue";
import { cn } from "@/lib/utils";

// One Application for the Candidate who submitted it. It never shows a transcript, audio or video.
export function CandidateApplicationDetail({ id }: { id: string }) {
  const t = useTranslations("candidate.applications.detail");
  const tActions = useTranslations("candidate.applications.actions");
  const user = useSessionUser();
  const cache = useQueryClient();
  const validId = z.uuid().safeParse(id).success;
  const query = useQuery({
    queryKey: candidateApplicationKeys.detail(user.id, id),
    queryFn: ({ signal }) => getCandidateApplication(id, signal),
    enabled: validId,
    // Status and the deadline move on the recruiter's side, so always ask again.
    refetchOnMount: "always",
    refetchInterval: 30_000,
    retry: false,
  });
  useBreadcrumbLabel(id, query.data?.job_posting_title);
  const denied = isAccessDenied(query.error);
  useEffect(() => {
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);
  const notFound = apiError(query.error).status === 404;

  return (
    <section className="w-full space-y-6">
      {!query.data && (
        <Link
          href={routes.applications}
          className="group -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm font-medium text-muted-foreground transition-colors duration-(--duration-quick) outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ArrowLeft
            className="size-4 transition-transform duration-(--duration-quick) group-hover:-translate-x-0.5 motion-reduce:transition-none"
            aria-hidden
          />
          {t("back")}
        </Link>
      )}

      {!validId ? (
        <ErrorState
          headingLevel={1}
          title={t("invalidTitle")}
          description={t("invalidBody")}
        >
          <Button
            asChild
            variant="outline"
            className="h-auto min-h-11 whitespace-normal py-2"
          >
            <Link href={routes.applications}>{t("back")}</Link>
          </Button>
        </ErrorState>
      ) : query.isPending ? (
        <div role="status" className="space-y-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-10 w-full rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
          <span className="sr-only">{t("loading")}</span>
        </div>
      ) : denied ? (
        <ErrorState
          headingLevel={1}
          title={t("deniedTitle")}
          description={t("deniedBody")}
        />
      ) : notFound ? (
        <ErrorState
          headingLevel={1}
          title={t("notFoundTitle")}
          description={t("notFoundBody")}
        >
          <Button
            asChild
            variant="outline"
            className="h-auto min-h-11 whitespace-normal py-2"
          >
            <Link href={routes.applications}>{t("back")}</Link>
          </Button>
        </ErrorState>
      ) : query.isError ? (
        <ErrorState
          headingLevel={1}
          title={t("errorTitle")}
          description={t("errorBody")}
          onRetry={() => void query.refetch()}
          retryLabel={tActions("tryAgain")}
          isRetrying={query.isFetching}
        />
      ) : (
        <ApplicationContent application={query.data} />
      )}
    </section>
  );
}

function ApplicationContent({
  application,
}: {
  application: CandidateApplication;
}) {
  const fmt = useFormatters();
  const t = useTranslations("candidate.applications.detail");
  const tActions = useTranslations("candidate.applications.actions");
  const now = useNow();
  const user = useSessionUser();
  const tInterviewer = useTranslations("candidate.applications.interviewer");
  const placeName = usePlaceName();
  const {
    status,
    interview_deadline: deadline,
    reject_reason: reason,
  } = application;
  const resuming = application.interview?.status === "in_progress";
  const passed =
    status === "interview_eligible" &&
    deadline !== null &&
    isDeadlinePassed(deadline, now);
  const canStart = application.can_start_interview && !passed;

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: routes.applications, label: t("back") }}
        title={application.job_posting_title}
        meta={
          <>
            <CandidateApplicationStatusBadge status={status} />
            {application.company_name && (
              <span className="[overflow-wrap:anywhere]">
                {[
                  application.company_name,
                  placeName(application.job_posting_location),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
            <span>
              {t("facts.submitted")}{" "}
              <time dateTime={application.created_at} className="tabular-nums">
                {formatSubmitted(application.created_at, fmt)}
              </time>
            </span>
          </>
        }
        actions={<WithdrawApplication application={application} />}
      />

      <div className="min-w-0 space-y-4">
        <section
          className={cn(
            "space-y-6 rounded-3xl p-5 sm:p-7",
            canStart
              ? "bg-hero text-hero-foreground"
              : "bg-card shadow-card ring-1 ring-border/70",
          )}
        >
          {/* While the CV waits, the badge and the progress bar already say so. */}
          {status !== "pending" && (
            <div className="flex items-start justify-between gap-6">
              <StatusMessage
                status={status}
                passed={passed}
                reason={reason}
                endReason={application.interview?.end_reason ?? null}
                t={t}
              />
              {/* Good news only: a rejection is read without a mascot. */}
              {(canStart || status === "approved") && (
                <Cue
                  mood={status === "approved" ? "cheer" : "hello"}
                  className="-my-1 hidden w-20 shrink-0 self-center sm:block"
                />
              )}
            </div>
          )}
          <ApplicationProgress application={application} onHero={canStart} />
          {canStart && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              {/* Navigation only: the start (or resume) happens after the microphone check. */}
              <ArrowButton
                aria-describedby="start-interview-note"
                href={`${routes.interviews.new.preflight}?applicationId=${encodeURIComponent(application.id)}`}
                label={resuming ? tActions("resume") : tActions("start")}
              />
              <p
                id="start-interview-note"
                className="min-w-0 flex-1 basis-64 text-sm text-hero-muted"
              >
                {resuming ? t("resumeNote") : t("startNote")}
              </p>
            </div>
          )}
        </section>

        {(deadline || application.interview) && (
          <Card className="rounded-3xl">
            <CardContent>
              <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                {deadline && (
                  <Fact label={t("facts.deadline")}>
                    <time dateTime={deadline} className="tabular-nums">
                      {formatDeadline(deadline, fmt)}
                    </time>
                  </Fact>
                )}
                {application.can_start_interview && deadline && (
                  <Fact label={t("facts.timeLeft")}>
                    <span className="inline-flex items-center gap-1 rounded-full bg-tone-sun-soft px-2.5 py-0.5 font-semibold text-tone-sun tabular-nums">
                      <Clock className="size-3.5" aria-hidden />
                      {timeLeftText(deadline, now, fmt)}
                    </span>
                  </Fact>
                )}
                {application.interview && (
                  <Fact label={t("facts.result")}>
                    {interviewResultText(application.interview, t)}
                  </Fact>
                )}
                {application.interview?.end_reason && (
                  <Fact label={t("facts.ended")}>
                    <span data-testid="interview-end-reason">
                      {t(`endReason.${application.interview.end_reason}`)}
                    </span>
                  </Fact>
                )}
              </dl>
            </CardContent>
          </Card>
        )}
        {canStart && (
          <CompanyInterviewer userId={user.id} applicationId={application.id} />
        )}
        {application.blocker &&
          application.blocker !== "awaiting_final_decision" &&
          application.blocker !== "awaiting_cv_review" &&
          // The headline and the reason already say how it ended.
          application.blocker !== "application_decided" && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-2xl bg-muted p-4 text-sm text-foreground"
            >
              <Info
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              />
              <p>{tInterviewer(`blockers.${application.blocker}`)}</p>
            </div>
          )}
        {canStart && !resuming && (
          <ShortWindowNotice
            deadline={deadline}
            durationMinutes={application.posting?.interview_duration}
            now={now}
          />
        )}
        <MyCv key={application.id} url={application.cv?.url ?? null} />
        {application.posting && (
          <PostingContent posting={application.posting} />
        )}
      </div>
    </div>
  );
}

type DetailTranslator = ReturnType<
  typeof useTranslations<"candidate.applications.detail">
>;

function StatusMessage({
  status,
  passed,
  reason,
  endReason,
  t,
}: {
  status: CandidateApplication["status"];
  passed: boolean;
  reason: string | null;
  endReason: NonNullable<CandidateApplication["interview"]>["end_reason"];
  t: DetailTranslator;
}) {
  let text: string;
  if (status === "pending") text = t("message.pending");
  else if (status === "interview_eligible")
    text = passed ? t("message.eligiblePassed") : t("message.eligible");
  else if (status === "interviewed")
    // Only an interview with every question answered is called complete.
    text =
      endReason === "completed"
        ? t("message.interviewed")
        : t("message.interviewEnded");
  else if (status === "approved") text = t("message.approved");
  else if (status === "withdrawn") text = t("message.withdrawn");
  else text = t("message.rejected");

  return (
    <div className="space-y-3">
      <p
        role="status"
        className="font-heading text-2xl leading-snug font-bold text-balance"
      >
        {text}
      </p>
      {status === "rejected" && reason && (
        <p className="rounded-xl bg-tone-rose-soft p-4 text-sm leading-relaxed font-medium text-foreground [overflow-wrap:anywhere]">
          {t("reason", { reason })}
        </p>
      )}
    </div>
  );
}

// Status only: a recruitment score, the transcript and recording are never shown to the Candidate.
function interviewResultText(
  interview: NonNullable<CandidateApplication["interview"]>,
  t: DetailTranslator,
): string {
  // Nor is a failed evaluation: for the Candidate the interview is done.
  if (interview.status === "completed" || interview.status === "failed")
    return t("result.completed");
  if (interview.status === "pending") return t("result.evaluating");
  return t("result.inProgress");
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}
