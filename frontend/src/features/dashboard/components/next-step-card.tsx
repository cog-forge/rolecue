"use client";

import { ArrowButton } from "@/components/ui/arrow-button";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { CalendarClock, PlayCircle, Sparkles } from "lucide-react";
import { Cue } from "@/components/cue/cue";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  candidateApplicationKeys,
  listCandidateApplications,
} from "@/features/candidate/applications/api/applications";
import { useFormatters } from "@/lib/i18n/use-formatters";
import type { PracticeQuery } from "../api/dashboard";
import { recentPractice } from "../utils/practice-summary";
import { DashboardCard, CardError, CardLoading } from "./dashboard-card";

const DAY = 24 * 60 * 60 * 1000;

export function NextStepCard({
  practice,
  className,
}: {
  practice: PracticeQuery;
  className?: string;
}) {
  const t = useTranslations("candidate.dashboard.nextStep");
  const user = useSessionUser();
  const fmt = useFormatters();
  const [now] = useState(() => Date.now());
  const applications = useQuery({
    queryKey: candidateApplicationKeys.list(user.id, 1),
    queryFn: ({ signal }) => listCandidateApplications(1, signal),
    retry: false,
  });
  const ready = applications.data?.items
    .filter((item) => item.can_start_interview)
    .sort(
      (a, b) =>
        (a.interview_deadline ? Date.parse(a.interview_deadline) : Infinity) -
        (b.interview_deadline ? Date.parse(b.interview_deadline) : Infinity),
    )[0];
  const ongoing = recentPractice(practice.data?.items ?? []).find(
    (item) => item.status === "in_progress",
  );
  // Cue speaks up when the invitation runs out within a day, and nods off when practice has stopped.
  const last = recentPractice(practice.data?.items ?? [])[0];
  const mood =
    ready?.interview_deadline &&
    Date.parse(ready.interview_deadline) - now < DAY
      ? "wow"
      : !ready &&
          !ongoing &&
          last &&
          now - Date.parse(last.started_at) > 7 * DAY
        ? "sleep"
        : "hello";
  return (
    <DashboardCard
      isLoading={applications.isPending}
      title={t("title")}
      className={className}
      icon={ready ? CalendarClock : ongoing ? PlayCircle : Sparkles}
      tone="hero"
      action={
        applications.data &&
        applications.data.total > applications.data.items.length ? (
          <Button asChild variant="link" className="h-11 px-0 text-xs">
            <Link href={routes.applications}>{t("allApplications")}</Link>
          </Button>
        ) : undefined
      }
    >
      {applications.isPending ? (
        <CardLoading label={t("loading")} />
      ) : applications.isError ? (
        <CardError
          message={t("error")}
          disabled={applications.isFetching}
          onRetry={() => void applications.refetch()}
        />
      ) : (
        <div className="space-y-4">
          <Badge
            variant="outline"
            className="gap-1.5 border-transparent bg-card/80 text-hero-foreground"
          >
            {ready ? (
              <CalendarClock
                aria-hidden
                className="size-3.5 shrink-0 text-brand-primary-ink"
              />
            ) : ongoing ? (
              <PlayCircle
                aria-hidden
                className="size-3.5 shrink-0 text-brand-primary-ink"
              />
            ) : (
              <Sparkles
                aria-hidden
                className="size-3.5 shrink-0 text-brand-primary-ink"
              />
            )}
            {ready ? t("invited") : ongoing ? t("ongoing") : t("practiceLabel")}
          </Badge>
          <p className="font-heading text-3xl leading-tight font-bold break-words">
            {ready
              ? ready.job_posting_title
              : ongoing
                ? ongoing.role_profile_title
                : t("practiceTitle")}
          </p>
          {ready?.company_name && (
            <p className="text-sm text-hero-muted">{ready.company_name}</p>
          )}
          {!ready && !ongoing && (
            <p className="text-sm leading-relaxed text-hero-muted">
              {t("practiceDescription")}
            </p>
          )}
          {ready?.interview_deadline && (
            <p className="flex items-start gap-2 text-xs leading-relaxed tabular-nums">
              <CalendarClock
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-brand-primary-ink"
              />
              {t("deadline", {
                date: fmt.date(ready.interview_deadline, "moment"),
              })}
            </p>
          )}
          {/* Cue sits on the edge of the card, beside the one thing to do. */}
          <div className="-mb-5 flex flex-wrap items-end justify-between gap-x-3 gap-y-2 sm:-mb-6">
            <ArrowButton
              variant="outline"
              className="mb-5 h-11 border-transparent sm:mb-6"
              href={
                ready
                  ? routes.application(ready.id)
                  : ongoing
                    ? routes.interviews.room(ongoing.id)
                    : routes.interviews.root
              }
              label={
                ready
                  ? t("openApplication")
                  : ongoing
                    ? t("openSession")
                    : t("practiceAction")
              }
            />
            <Cue mood={mood} className="-mr-1 -mb-1 ml-auto w-32" />
          </div>
        </div>
      )}
    </DashboardCard>
  );
}
