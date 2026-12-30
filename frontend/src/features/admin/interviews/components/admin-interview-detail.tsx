"use client";

import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Briefcase,
  CheckCircle2,
  CircleOff,
  GraduationCap,
} from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/layout/page-header";
import { UserAvatar } from "@/components/account/user-avatar";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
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
import { useBreadcrumbLabel } from "@/components/layout/breadcrumb-labels";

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
  useBreadcrumbLabel(
    id,
    detail.data?.job_posting?.title ?? detail.data?.role_profile?.title,
  );
  const notFound =
    !validId || adminInterviewErrorCode(detail.error) === "INTERVIEW_NOT_FOUND";
  const denied = isAdminInterviewAccessError(detail.error);

  return (
    <section
      className="w-full min-w-0 space-y-6"
      aria-label={t("detail.label")}
    >
      <PageHeader
        back={{ href: routes.admin.interviews, label: t("detail.back") }}
        title={t("detail.title")}
        description={t("detail.description")}
      />
      {notFound ? (
        <EmptyState
          title={t("detail.notFoundTitle")}
          description={t("detail.notFoundDescription")}
          action={{
            label: t("detail.back"),
            href: routes.admin.interviews,
            icon: ArrowLeft,
            variant: "outline",
          }}
        />
      ) : denied ? (
        <ErrorState
          title={t("accessDenied.title")}
          description={t("accessDenied.message")}
          onRetry={() => void detail.refetch()}
          isRetrying={detail.isFetching}
          retryLabel={t("accessDenied.retry")}
        />
      ) : detail.error ? (
        <ErrorState
          description={t("detail.loadFailed")}
          onRetry={() => void detail.refetch()}
          retryLabel={tCommon("actions.retry")}
          isRetrying={detail.isFetching}
        />
      ) : detail.isPending ? (
        <div
          role="status"
          aria-label={t("detail.loadingLabel")}
          className="flex flex-col gap-6 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-4 sm:p-6"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Skeleton className="size-12 rounded-full" />
              <div className="space-y-2">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-4 w-52" />
              </div>
            </div>
            <Skeleton className="h-6 w-24 rounded-full" />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((stat) => (
              <Skeleton key={stat} className="h-20 rounded-xl" />
            ))}
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            {[0, 1].map((col) => (
              <div key={col} className="space-y-3">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ))}
          </div>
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
  const TypeIcon = interview.type === "recruitment" ? Briefcase : GraduationCap;
  const ReportIcon = interview.has_report ? CheckCircle2 : CircleOff;
  const RecordingIcon = interview.has_recording ? CheckCircle2 : CircleOff;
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
        ? interview.type === "recruitment"
          ? values("privateScore")
          : values("notScored")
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
    <div className="flex flex-col gap-6 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-4 text-card-foreground sm:p-6">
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
          <Badge
            variant={interview.type === "recruitment" ? "outline" : "secondary"}
            className="h-6 gap-1.5 px-2.5"
          >
            <TypeIcon className="size-3.5 shrink-0" aria-hidden />
            {types(interview.type)}
          </Badge>
        </div>
      </div>
      <dl className="grid gap-3 sm:grid-cols-3">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-muted px-4 py-3">
            <dt className="text-xs font-medium text-muted-foreground">
              {label}
            </dt>
            <dd className="mt-1 text-2xl font-heading font-extrabold tabular-nums">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="interview-setup" className="min-w-0">
          <h2
            id="interview-setup"
            className="mb-2 text-base font-bold text-foreground"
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
            className="mb-2 text-base font-bold text-foreground"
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
                <Badge
                  variant={interview.has_report ? "positive" : "secondary"}
                  className="h-6 gap-1.5 px-2.5"
                >
                  <ReportIcon className="size-3.5 shrink-0" aria-hidden />
                  {interview.has_report
                    ? values("available")
                    : values("notAvailable")}
                </Badge>
              </dd>
            </div>
            <div className="grid gap-1 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
              <dt className="text-muted-foreground">{fields("recording")}</dt>
              <dd>
                <Badge
                  variant={interview.has_recording ? "positive" : "secondary"}
                  className="h-6 gap-1.5 px-2.5"
                >
                  <RecordingIcon className="size-3.5 shrink-0" aria-hidden />
                  {interview.has_recording
                    ? values("recorded")
                    : values("notRecorded")}
                </Badge>
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
