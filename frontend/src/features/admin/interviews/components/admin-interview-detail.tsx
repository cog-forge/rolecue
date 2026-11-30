"use client";
import { ErrorState } from "@/components/ui/error-state";

import { EmptyState } from "@/components/ui/empty-state";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/account/user-avatar";
import { StatusBadge } from "@/components/data-table/panel-controls";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  adminInterviewErrorCode,
  adminInterviewKeys,
  getAdminInterview,
  isAdminInterviewAccessError,
  type AdminInterviewDetail as InterviewDetail,
} from "../api/interviews";

// Read-only operational view. Recording, transcript and answer content are never rendered here.
export function AdminInterviewDetail({ id }: { id: string }) {
  const t = useTranslations("admin.interviews");
  const tCommon = useTranslations("common");
  const viewer = useSessionUser();
  const validId = z.uuid().safeParse(id).success;
  const detail = useQuery({
    queryKey: adminInterviewKeys.detail(viewer.id, id),
    queryFn: ({ signal }) => getAdminInterview(id, signal),
    enabled: validId && viewer.role === "admin",
    staleTime: 0,
    retry: false,
  });
  const notFound =
    !validId || adminInterviewErrorCode(detail.error) === "INTERVIEW_NOT_FOUND";
  const denied = isAdminInterviewAccessError(detail.error);

  return (
    <section className="min-w-0 space-y-7" aria-label={t("detail.label")}>
      <Link
        href={routes.admin.interviews}
        className="inline-flex h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("detail.back")}
      </Link>
      <header className="space-y-2">
        <p className="text-xs font-semibold tracking-[0.14em] text-workspace-accent uppercase">
          {t("eyebrow")}
        </p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {t("detail.title")}
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {t("detail.description")}
        </p>
      </header>
      {notFound ? (
        <EmptyState
          title={t("detail.notFoundTitle")}
          description={t("detail.notFoundDescription")}
        ></EmptyState>
      ) : denied ? (
        <div className="space-y-3 rounded-xl border p-5">
          <p role="alert">{t("accessDenied.message")}</p>
          <Button
            variant="outline"
            className="h-11"
            disabled={detail.isFetching}
            onClick={() => void detail.refetch()}
          >
            {t("accessDenied.retry")}
          </Button>
        </div>
      ) : detail.error ? (
        <ErrorState
          description={t("detail.loadFailed")}
          onRetry={() => void detail.refetch()}
          retryLabel={tCommon("actions.retry")}
          isRetrying={detail.isFetching}
        ></ErrorState>
      ) : detail.isPending ? (
        <div
          role="status"
          aria-label={t("detail.loadingLabel")}
          className="space-y-3 rounded-xl border p-5"
        >
          <Skeleton className="h-10" />
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} className="h-12" />
          ))}
        </div>
      ) : (
        <InterviewDetailFields interview={detail.data} />
      )}
    </section>
  );
}

function InterviewDetailFields({ interview }: { interview: InterviewDetail }) {
  const t = useTranslations("admin.interviews.detail");
  const types = useTranslations("admin.interviews.type");
  const values = useTranslations("admin.interviews.values");
  const fmt = useFormatters();
  const fields = useTranslations("admin.interviews.detail.fields");
  const ownerName = interview.owner.name || t("notProvided");
  const ended =
    interview.completed_at === null
      ? values("inProgress")
      : interview.end_reason
        ? values(`endReason.${interview.end_reason}`)
        : values("endReason.unknown");
  const stats: [string, string][] = [
    [
      fields("score"),
      interview.score === null
        ? values("notScored")
        : fmt.number(interview.score),
    ],
    [fields("questions"), fmt.number(interview.question_count)],
    [fields("turns"), fmt.number(interview.turn_count)],
  ];
  const setup: [string, string][] = [
    [
      fields("roleProfile"),
      interview.role_profile?.title ?? t("noRoleProfile"),
    ],
    [
      fields("jobPosting"),
      interview.job_posting ? interview.job_posting.title : t("noJobPosting"),
    ],
    [fields("avatar"), interview.avatar?.name ?? t("none")],
    [fields("voice"), interview.voice?.name ?? t("none")],
  ];
  return (
    <div className="flex flex-col gap-6 rounded-2xl border bg-card p-4 text-card-foreground shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <UserAvatar
            id={interview.owner.id}
            name={ownerName}
            className="size-12"
          />
          <div className="flex min-w-0 flex-col">
            <p className="truncate text-lg font-semibold tracking-[-0.01em]">
              {ownerName}
            </p>
            <p className="truncate text-sm text-muted-foreground">
              {interview.owner.email}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="sr-only">{fields("type")}</span>
          <StatusBadge
            tone={interview.type === "recruitment" ? "outline" : "neutral"}
          >
            {types(interview.type)}
          </StatusBadge>
        </div>
      </div>
      <dl className="grid gap-3 sm:grid-cols-3">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-xl border bg-muted/30 px-4 py-3">
            <dt className="text-xs font-medium text-muted-foreground">
              {label}
            </dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="interview-setup" className="min-w-0">
          <h2
            id="interview-setup"
            className="mb-1 text-xs font-medium text-muted-foreground"
          >
            {t("sections.setup")}
          </h2>
          <dl className="divide-y text-sm">
            {setup.map(([label, value]) => (
              <div
                key={label}
                className="grid gap-1 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4"
              >
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium break-words">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section aria-labelledby="interview-status" className="min-w-0">
          <h2
            id="interview-status"
            className="mb-1 text-xs font-medium text-muted-foreground"
          >
            {t("sections.status")}
          </h2>
          <dl className="divide-y text-sm">
            <div className="grid gap-1 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
              <dt className="text-muted-foreground">{fields("ended")}</dt>
              <dd className="font-medium">{ended}</dd>
            </div>
            <div className="grid gap-1 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
              <dt className="text-muted-foreground">{fields("report")}</dt>
              <dd>
                <StatusBadge
                  tone={interview.has_report ? "positive" : "neutral"}
                >
                  {interview.has_report
                    ? values("available")
                    : values("notAvailable")}
                </StatusBadge>
              </dd>
            </div>
            <div className="grid gap-1 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
              <dt className="text-muted-foreground">{fields("recording")}</dt>
              <dd>
                <StatusBadge
                  tone={interview.has_recording ? "positive" : "neutral"}
                >
                  {interview.has_recording
                    ? values("recorded")
                    : values("notRecorded")}
                </StatusBadge>
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
