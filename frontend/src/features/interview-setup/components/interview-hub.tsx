"use client";

import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  BriefcaseBusiness,
  History,
  Play,
  Plus,
} from "lucide-react";
import { PageHeader, pillClass } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  listRoleProfiles,
  roleProfileKeys,
} from "@/features/role-profile/api/requests";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import {
  useUnfinishedPractice,
  type UnfinishedPractice,
} from "../api/setup-catalog";
import { setupHref } from "../lib/setup-params";
import { PracticeProgress } from "./resume-callout";
import { RecentPractice } from "./recent-practice";

const SHORTCUT_COUNT = 3;

export function InterviewHub() {
  const t = useTranslations("candidate.interviewHub");
  const { id: userId } = useSessionUser();
  const unfinished = useUnfinishedPractice(userId);
  const sessions = [...(unfinished.data?.values() ?? [])].sort(
    (a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt),
  );

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 pb-6 sm:space-y-8">
      <PageHeader
        title={t("title")}
        actions={
          <Button asChild variant="outline" className={`${pillClass} h-11`}>
            <Link href={routes.history}>
              <History aria-hidden />
              {t("history")}
            </Link>
          </Button>
        }
      />

      {unfinished.isPending ? (
        <Skeleton
          role="status"
          aria-label={t("resume.loading")}
          className="h-24 rounded-xl"
        />
      ) : unfinished.isError ? (
        <ErrorState
          description={t("resume.error")}
          onRetry={() => void unfinished.refetch()}
          retryLabel={t("retry")}
          isRetrying={unfinished.isFetching}
        />
      ) : sessions.length > 0 ? (
        <ResumeList sessions={sessions} />
      ) : null}

      <section
        aria-labelledby="new-practice"
        className="relative isolate overflow-hidden rounded-2xl border border-rolecue-brand/15 bg-rolecue-hero-surface"
      >
        <div className="space-y-3 p-6 sm:w-3/5 sm:p-8">
          <h2
            id="new-practice"
            className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl"
          >
            {t("practice.title")}
          </h2>
          <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
            {t("practice.description")}
          </p>
          <Button asChild className="mt-2 h-11 rounded-full px-5">
            <Link href={routes.interviews.new.setup}>
              <Plus aria-hidden />
              {t("newInterview")}
            </Link>
          </Button>
        </div>
        <div className="absolute inset-y-0 right-0 -z-10 hidden w-2/5 sm:block">
          <Image
            src="/images/features/spoken-interviews.webp"
            alt=""
            fill
            sizes="(min-width: 1280px) 410px, (min-width: 640px) 40vw, 1px"
            className="object-cover object-[center_40%]"
          />
        </div>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <RecentPractice userId={userId} />
        <QuickStart userId={userId} unfinished={unfinished.data} />
      </div>
    </div>
  );
}

function ResumeList({ sessions }: { sessions: UnfinishedPractice[] }) {
  const t = useTranslations("candidate.interviewHub.resume");

  return (
    <section aria-labelledby="resume-practice" className="space-y-3">
      <h2 id="resume-practice" className="text-lg font-semibold">
        {t("title")}
      </h2>
      <p className="text-sm text-muted-foreground">{t("note")}</p>
      <ul className="divide-y overflow-hidden rounded-xl border border-rolecue-brand/20 bg-rolecue-hero-surface/50">
        {sessions.map((session) => {
          const title = session.title || t("untitled");
          const progress = session.questionCount
            ? (session.answeredCount / session.questionCount) * 100
            : 0;
          const href = setupHref(routes.interviews.new.preflight, {
            roleProfileId: session.roleProfileId,
            focusItemId: session.focusItemId ?? undefined,
          });
          return (
            <li
              key={session.id}
              className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:gap-5 sm:p-5"
            >
              <div className="min-w-0 flex-1 space-y-2">
                <h3 className="font-semibold [overflow-wrap:anywhere]">
                  {title}
                </h3>
                <p className="text-sm text-muted-foreground">
                  <PracticeProgress session={session} />
                </p>
                <Progress
                  value={progress}
                  aria-label={t("progressLabel", { title })}
                  className="h-1.5 max-w-xs bg-foreground/10 [&>[data-slot=progress-indicator]]:bg-rolecue-brand"
                />
              </div>
              <Button
                asChild
                className="h-11 shrink-0 self-start sm:self-center"
              >
                <Link href={href} aria-label={t("actionLabel", { title })}>
                  <Play aria-hidden />
                  {t("action")}
                </Link>
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function QuickStart({
  userId,
  unfinished,
}: {
  userId: string;
  unfinished?: ReadonlyMap<string, UnfinishedPractice>;
}) {
  const t = useTranslations("candidate.interviewHub");
  const errors = useTranslations("errors");
  const seniority = useTranslations("candidate.setup.roleProfile.seniority");
  const profiles = useQuery({
    queryKey: roleProfileKeys.list(userId, 0),
    queryFn: ({ signal }) => listRoleProfiles(0, signal),
    refetchOnMount: "always",
    retry: false,
  });
  const shortcuts = (profiles.data?.items ?? [])
    .filter(
      (profile) =>
        profile.status === "confirmed" && !unfinished?.has(profile.id),
    )
    .slice(0, SHORTCUT_COUNT);

  return (
    <section
      aria-labelledby="practice-shortcuts"
      className="min-w-0 rounded-xl border bg-card p-4 sm:p-5"
    >
      <h2
        id="practice-shortcuts"
        className="text-lg font-semibold tracking-tight"
      >
        {t("profiles.title")}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {t("profiles.description")}
      </p>
      {profiles.isPending ? (
        <Skeleton
          role="status"
          aria-label={t("profiles.loading")}
          className="mt-4 h-28 rounded-lg"
        />
      ) : profiles.isError ? (
        <ErrorState
          description={apiErrorMessage(
            errors,
            profiles.error,
            t("profiles.loadFailed"),
          )}
          onRetry={() => void profiles.refetch()}
          retryLabel={t("retry")}
          isRetrying={profiles.isFetching}
        />
      ) : shortcuts.length > 0 ? (
        <ul className="mt-3 divide-y">
          {shortcuts.map((profile) => (
            <li key={profile.id}>
              <Link
                href={setupHref(routes.interviews.new.interviewer, {
                  roleProfileId: profile.id,
                })}
                aria-label={t("profiles.startLabel", { title: profile.title })}
                className="group flex min-h-11 items-center gap-3 rounded-md py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-rolecue-brand/10 text-rolecue-brand">
                  <BriefcaseBusiness aria-hidden className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium [overflow-wrap:anywhere] group-hover:underline group-hover:underline-offset-4">
                    {profile.title}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {seniority(profile.seniorityLevel ?? "notSet")}
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-rolecue-brand">
                  {t("profiles.start")}
                  <ArrowRight aria-hidden className="size-3.5" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          {profiles.data.pagination.total === 0
            ? t("profiles.createFirst")
            : t("profiles.noShortcuts")}
        </p>
      )}
      <Button asChild variant="outline" className="mt-3 h-11">
        <Link href={routes.roleProfiles.root}>{t("profiles.manage")}</Link>
      </Button>
    </section>
  );
}
