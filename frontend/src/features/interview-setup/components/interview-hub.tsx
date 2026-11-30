"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowRight, Play, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CometCard } from "@/components/ui/comet-card";
import { ErrorState } from "@/components/ui/error-state";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  listRoleProfiles,
  roleProfileKeys,
} from "@/features/role-profile/api/requests";
import type { RoleSummary } from "@/features/role-profile/schemas/role-profile-schema";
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
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-5 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-200 sm:pb-6">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {t("title")}
        </h1>
        <Button
          asChild
          variant="outline"
          className="h-11 motion-safe:transition-[translate,background-color,border-color] motion-safe:hover:-translate-y-px motion-safe:active:translate-y-px"
        >
          <Link href={routes.interviews.new.setup}>
            <Plus aria-hidden />
            {t("newInterview")}
          </Link>
        </Button>
      </header>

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

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)]">
        <QuickStart userId={userId} unfinished={unfinished.data} />
        <RecentPractice userId={userId} />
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
      <ul className="divide-y rounded-xl border bg-card">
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
                className="h-11 shrink-0 self-start motion-safe:transition-[translate,background-color] motion-safe:hover:-translate-y-px motion-safe:active:translate-y-px sm:self-center"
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
  const [first, ...otherProfiles] = shortcuts;

  return (
    <section aria-labelledby="practice-shortcuts" className="min-w-0 space-y-4">
      <h2
        id="practice-shortcuts"
        className="flex min-h-11 items-center text-lg font-semibold tracking-tight"
      >
        {t("profiles.title")}
      </h2>
      {profiles.isPending ? (
        <Skeleton
          role="status"
          aria-label={t("profiles.loading")}
          className="h-40 rounded-xl"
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
      ) : first ? (
        <>
          <CometCard rotateDepth={5} translateDepth={3}>
            <div className="space-y-5 rounded-2xl border border-white/10 bg-(--rolecue-surface-dark) p-5 text-(--rolecue-on-dark) shadow-sm sm:p-6">
              <div className="space-y-1.5">
                <h3 className="text-2xl font-semibold tracking-tight text-pretty [overflow-wrap:anywhere]">
                  {first.title}
                </h3>
                <p className="text-sm text-(--rolecue-on-dark-muted)">
                  {seniority(first.seniorityLevel ?? "notSet")}
                </p>
              </div>
              <Button
                asChild
                className="h-11 bg-(--rolecue-on-dark) px-3.5 text-(--rolecue-surface-dark) hover:bg-(--rolecue-on-dark-muted) focus-visible:ring-white/70"
              >
                <Link
                  href={interviewerHref(first)}
                  aria-label={t("profiles.startLabel", { title: first.title })}
                >
                  {t("profiles.startInterview")}
                  <ArrowRight aria-hidden />
                </Link>
              </Button>
            </div>
          </CometCard>
          {otherProfiles.length > 0 && (
            <ul className="divide-y border-b">
              {otherProfiles.map((profile) => (
                <li key={profile.id}>
                  <Link
                    href={interviewerHref(profile)}
                    aria-label={t("profiles.startLabel", {
                      title: profile.title,
                    })}
                    className="group flex min-h-12 items-center justify-between gap-3 rounded-sm py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-medium [overflow-wrap:anywhere] group-hover:underline group-hover:underline-offset-4">
                        {profile.title}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {seniority(profile.seniorityLevel ?? "notSet")}
                      </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-2 text-sm font-medium text-rolecue-brand">
                      {t("profiles.start")}
                      <ArrowRight
                        aria-hidden
                        className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
                      />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <div className="space-y-3 rounded-xl border bg-card p-5">
          {profiles.data.pagination.total === 0 ? (
            <>
              <p className="text-sm text-muted-foreground">
                {t("profiles.createFirst")}
              </p>
              <Button asChild className="h-11">
                <Link href={routes.roleProfiles.new}>{t("profiles.add")}</Link>
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {t("profiles.noShortcuts")}
              </p>
              <Button asChild variant="outline" className="h-11">
                <Link href={routes.roleProfiles.root}>
                  {t("profiles.manage")}
                </Link>
              </Button>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function interviewerHref(profile: RoleSummary) {
  return setupHref(routes.interviews.new.interviewer, {
    roleProfileId: profile.id,
  });
}
