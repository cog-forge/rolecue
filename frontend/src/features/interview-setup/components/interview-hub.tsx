"use client";

import Link from "next/link";
import { useId } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowRight, FileText, History, Plus } from "lucide-react";
import { PageHeader, pillClass } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  listRoleProfiles,
  ROLE_PROFILES_PAGE_SIZE,
  roleProfileKeys,
} from "@/features/role-profile/api/requests";
import { RoleProfileStatus } from "@/features/role-profile/components/role-profile-status";
import type { RoleSummary } from "@/features/role-profile/schemas/role-profile-schema";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  useUnfinishedPractice,
  type UnfinishedPractice,
} from "../api/setup-catalog";
import { setupHref } from "../lib/setup-params";
import { PracticeProgress } from "./resume-callout";

// Where a Candidate picks practice back up: the interviews left unfinished, and every Role Profile
// with the one next step it can take. History stays the archive of finished sessions.
export function InterviewHub() {
  const t = useTranslations("candidate.interviewHub");
  const errors = useTranslations("errors");
  const user = useSessionUser();
  const profiles = useInfiniteQuery({
    queryKey: [...roleProfileKeys.lists(user.id), "hub"],
    queryFn: ({ pageParam, signal }) => listRoleProfiles(pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: ({ pagination }) =>
      pagination.offset + ROLE_PROFILES_PAGE_SIZE < pagination.total
        ? pagination.offset + ROLE_PROFILES_PAGE_SIZE
        : undefined,
    refetchOnMount: "always",
    retry: false,
  });
  const unfinished = useUnfinishedPractice(user.id);
  const loaded = profiles.data?.pages.flatMap((page) => page.items) ?? [];
  const resumable = [...(unfinished.data?.values() ?? [])].sort(
    (a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt),
  );

  return (
    <div className="mx-auto w-full max-w-4xl space-y-8 pb-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <Button asChild variant="outline" className={pillClass}>
              <Link href={routes.history}>{t("history")}</Link>
            </Button>
            <Button asChild className={pillClass}>
              <Link href={routes.interviews.new.jobDescription}>
                <Plus aria-hidden className="size-4" />
                {t("newInterview")}
              </Link>
            </Button>
          </>
        }
      />

      {unfinished.isPending ? (
        <Skeleton
          role="status"
          aria-label={t("resume.loading")}
          className="h-28 rounded-xl"
        />
      ) : unfinished.isError ? (
        <p
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm"
        >
          {t("resume.error")}
          <Button
            variant="outline"
            className="h-11"
            disabled={unfinished.isFetching}
            onClick={() => void unfinished.refetch()}
          >
            {t("retry")}
          </Button>
        </p>
      ) : (
        resumable.length > 0 && (
          <ResumeList sessions={resumable} profiles={loaded} />
        )
      )}

      <section aria-labelledby="hub-profiles" className="space-y-3">
        <h2 id="hub-profiles" className="text-base font-semibold">
          {t("profiles.title")}
        </h2>
        {profiles.isPending ? (
          <div role="status" className="space-y-3">
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} className="h-[4.5rem] rounded-xl" />
            ))}
            <span className="sr-only">{t("profiles.loading")}</span>
          </div>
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
        ) : loaded.length === 0 ? (
          <EmptyState
            variant="card"
            icons={[FileText]}
            title={t("empty.title")}
            description={t("empty.description")}
            action={{
              label: t("empty.action"),
              href: routes.interviews.new.jobDescription,
            }}
          />
        ) : (
          <>
            <ul className="divide-y rounded-xl border bg-card">
              {loaded.map((profile) => (
                <ProfileRow
                  key={profile.id}
                  profile={profile}
                  resumable={unfinished.data?.get(profile.id)}
                />
              ))}
            </ul>
            {profiles.hasNextPage && (
              <Button
                variant="ghost"
                className="h-11"
                disabled={profiles.isFetchingNextPage}
                onClick={() => void profiles.fetchNextPage()}
              >
                {profiles.isFetchingNextPage
                  ? t("profiles.loadingMore")
                  : t("profiles.loadMore")}
              </Button>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function resumeHref(session: UnfinishedPractice) {
  return setupHref(routes.interviews.new.preflight, {
    roleProfileId: session.roleProfileId,
    focusItemId: session.focusItemId ?? undefined,
  });
}

function ResumeList({
  sessions,
  profiles,
}: {
  sessions: readonly UnfinishedPractice[];
  profiles: readonly RoleSummary[];
}) {
  const t = useTranslations("candidate.interviewHub.resume");
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div className="space-y-1">
        <h2 id={headingId} className="text-base font-semibold">
          {t("title")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("note")}</p>
      </div>
      <ul className="divide-y overflow-hidden rounded-xl bg-rolecue-hero-surface/60">
        {sessions.map((session) => {
          const title =
            session.title ??
            profiles.find((profile) => profile.id === session.roleProfileId)
              ?.title ??
            t("untitled");
          const percent =
            session.questionCount > 0
              ? Math.round(
                  (session.answeredCount / session.questionCount) * 100,
                )
              : 0;
          return (
            <li
              key={session.id}
              className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:p-5"
            >
              <div className="min-w-0 flex-1 space-y-2.5">
                <p className="font-semibold [overflow-wrap:anywhere]">
                  {title}
                </p>
                <Progress
                  value={percent}
                  aria-label={t("progressLabel", { title })}
                  className="h-1.5 max-w-sm bg-foreground/10 [&>[data-slot=progress-indicator]]:bg-rolecue-brand"
                />
                <p className="text-sm text-muted-foreground">
                  <PracticeProgress session={session} />
                </p>
              </div>
              <Button
                asChild
                className="h-11 w-full shrink-0 sm:w-auto"
                aria-label={t("actionLabel", { title })}
              >
                <Link href={resumeHref(session)}>
                  {t("action")}
                  <ArrowRight aria-hidden className="size-4" />
                </Link>
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ProfileRow({
  profile,
  resumable,
}: {
  profile: RoleSummary;
  resumable?: UnfinishedPractice;
}) {
  const t = useTranslations("candidate.interviewHub.profiles");
  const seniority = useTranslations("candidate.setup.roleProfile.seniority");
  const fmt = useFormatters();
  const ready = profile.status === "confirmed";
  const action = ready
    ? resumable
      ? { label: t("resume"), href: resumeHref(resumable) }
      : {
          label: t("start"),
          href: setupHref(routes.interviews.new.setup, {
            roleProfileId: profile.id,
          }),
        }
    : profile.status === "analyzing"
      ? {
          label: t("checkProgress"),
          href: routes.roleProfiles.detail(profile.id),
        }
      : { label: t("review"), href: routes.roleProfiles.detail(profile.id) };
  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-5">
      <div className="min-w-0">
        <div className="min-w-0 space-y-1">
          <Link
            href={routes.roleProfiles.detail(profile.id)}
            className="inline-block rounded-sm font-semibold underline-offset-4 outline-none [overflow-wrap:anywhere] hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {profile.title}
          </Link>
          <p className="text-sm text-muted-foreground">
            {profile.seniorityLevel
              ? seniority(profile.seniorityLevel)
              : seniority("notSet")}
            {" · "}
            {t("created", {
              date: fmt.date(profile.createdAt, "dayMonthYear"),
            })}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:justify-end">
        {!ready && <RoleProfileStatus status={profile.status} />}
        {resumable && (
          <Badge className="h-6 gap-1.5 bg-rolecue-brand/10 text-rolecue-brand">
            <History aria-hidden="true" />
            {t("unfinished")}
          </Badge>
        )}
        <Button
          asChild
          variant="outline"
          className="h-11"
          aria-label={t("actionLabel", {
            action: action.label,
            title: profile.title,
          })}
        >
          <Link href={action.href}>{action.label}</Link>
        </Button>
      </div>
    </li>
  );
}
