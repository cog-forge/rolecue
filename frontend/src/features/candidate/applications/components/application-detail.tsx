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
import { PostingContent } from "./posting-content";
import { ShortWindowNotice } from "./short-window-notice";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useTranslations } from "next-intl";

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
  const denied = isAccessDenied(query.error);
  useEffect(() => {
    if (denied) void cache.invalidateQueries({ queryKey: ["auth", "me"] });
  }, [cache, denied]);
  const notFound = apiError(query.error).status === 404;

  return (
    <section className="mx-auto w-full max-w-4xl space-y-6">
      <Link
        href={routes.applications}
        className="group -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm font-medium text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ArrowLeft
          className="size-4 transition-transform duration-150 group-hover:-translate-x-0.5 motion-reduce:transition-none"
          aria-hidden
        />
        {t("back")}
      </Link>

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

  return (
    <div className="space-y-6 duration-300 animate-in fade-in motion-reduce:animate-none">
      <header className="space-y-3">
        <p className="text-xs font-semibold tracking-[0.14em] text-brand-primary-ink uppercase">
          {t("eyebrow")}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-balance [overflow-wrap:anywhere] sm:text-[1.75rem] sm:leading-tight">
          {application.job_posting_title}
        </h1>
        {application.company_name && (
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {[
              application.company_name,
              placeName(application.job_posting_location),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        <ApplicationProgress application={application} className="pt-2" />
      </header>

      <Card>
        <CardContent className="space-y-5">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <Fact label={t("facts.status")}>
              <CandidateApplicationStatusBadge status={status} />
            </Fact>
            <Fact label={t("facts.submitted")}>
              <time dateTime={application.created_at} className="tabular-nums">
                {formatSubmitted(application.created_at, fmt)}
              </time>
            </Fact>
            {deadline && (
              <Fact label={t("facts.deadline")}>
                <time dateTime={deadline} className="tabular-nums">
                  {formatDeadline(deadline, fmt)}
                </time>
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
            {application.can_start_interview && deadline && (
              <Fact label={t("facts.timeLeft")}>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 font-semibold text-amber-700 tabular-nums dark:text-amber-300">
                  <Clock className="size-3.5" aria-hidden />
                  {timeLeftText(deadline, now, fmt)}
                </span>
              </Fact>
            )}
          </dl>

          <StatusMessage
            status={status}
            passed={passed}
            reason={reason}
            t={t}
          />
        </CardContent>
      </Card>

      {application.blocker &&
        application.blocker !== "awaiting_final_decision" && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/40 p-3.5 text-sm text-foreground"
          >
            <Info
              aria-hidden
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            />
            <p>{tInterviewer(`blockers.${application.blocker}`)}</p>
          </div>
        )}
      {application.can_start_interview && !passed && !resuming && (
        <ShortWindowNotice
          deadline={deadline}
          durationMinutes={application.posting?.interview_duration}
          now={now}
        />
      )}
      {application.can_start_interview && !passed && (
        <CompanyInterviewer userId={user.id} applicationId={application.id} />
      )}
      {application.can_start_interview && !passed && (
        <div className="space-y-3 rounded-xl border border-brand-primary/20 bg-brand-primary/5 p-4 sm:p-5">
          {/* Navigation only: the start (or resume) happens after the microphone check. */}
          <ArrowButton
            aria-describedby="start-interview-note"
            href={`${routes.interviews.new.preflight}?applicationId=${encodeURIComponent(application.id)}`}
            label={resuming ? tActions("resume") : tActions("start")}
          />
          <p
            id="start-interview-note"
            className="text-sm text-muted-foreground"
          >
            {resuming ? t("resumeNote") : t("startNote")}
          </p>
        </div>
      )}
      {application.posting && <PostingContent posting={application.posting} />}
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
  t,
}: {
  status: CandidateApplication["status"];
  passed: boolean;
  reason: string | null;
  t: DetailTranslator;
}) {
  let text: string;
  if (status === "pending") text = t("message.pending");
  else if (status === "interview_eligible")
    text = passed ? t("message.eligiblePassed") : t("message.eligible");
  else if (status === "interviewed") text = t("message.interviewed");
  else if (status === "approved") text = t("message.approved");
  else text = t("message.rejected");

  return (
    <div className="space-y-3 border-t pt-4 text-sm">
      <p role="status" className="font-medium text-foreground">
        {text}
      </p>
      {status === "rejected" && reason && (
        <div className="rounded-xl border border-destructive/35 bg-destructive/[0.06] p-3.5">
          <p className="border-l-2 border-destructive pl-3 text-sm leading-relaxed font-medium text-foreground [overflow-wrap:anywhere]">
            {t("reason", { reason })}
          </p>
        </div>
      )}
    </div>
  );
}

// Status only: a recruitment score, the transcript and recording are never shown to the Candidate.
function interviewResultText(
  interview: NonNullable<CandidateApplication["interview"]>,
  t: DetailTranslator,
): string {
  if (interview.status === "completed") return t("result.completed");
  if (interview.status === "failed") return t("result.unavailable");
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
