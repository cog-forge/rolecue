"use client";

import { ArrowButton } from "@/components/ui/arrow-button";
import { useTranslations } from "next-intl";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { EmptyState } from "@/components/ui/empty-state";
import {
  CircleCheck,
  Eye,
  FileEdit,
  FileText,
  LoaderCircle,
  type LucideIcon,
  FileUser,
} from "lucide-react";
import { routes } from "@/config/routes";
import { cn } from "@/lib/utils";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { dashboardKeys, listDashboardRoleProfiles } from "../api/dashboard";
import type {
  RoleProfileStatus,
  RoleProfileSummary,
} from "../schemas/dashboard-schema";
import { subjectTone } from "@/lib/tone";
import { CardError, CardLoading, DashboardCard } from "./dashboard-card";

const PREVIEW_COUNT = 3;

const profileStatusMeta: Record<
  RoleProfileStatus,
  { icon: LucideIcon; className: string }
> = {
  draft: {
    icon: FileEdit,
    className: "bg-muted text-muted-foreground ring-border",
  },
  analyzing: {
    icon: LoaderCircle,
    className:
      "bg-brand-secondary text-brand-secondary-foreground ring-brand-primary/20",
  },
  review: {
    icon: Eye,
    className:
      "bg-brand-secondary/70 text-brand-secondary-foreground ring-brand-primary/20",
  },
  confirmed: {
    icon: CircleCheck,
    className:
      "bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink) ring-(--rolecue-status-on-ink)/20",
  },
};

export function RoleProfilesCard({ className }: { className?: string }) {
  const t = useTranslations("candidate.dashboard.profiles");
  const user = useSessionUser();
  const query = useQuery({
    queryKey: dashboardKeys.roleProfiles(user.id),
    queryFn: ({ signal }) => listDashboardRoleProfiles(PREVIEW_COUNT, signal),
    retry: false,
  });

  return (
    <DashboardCard
      icon={FileUser}
      iconTone={subjectTone.role}
      title={t("title")}
      className={className}
      isLoading={query.isPending}
    >
      {query.isPending ? (
        <CardLoading label={t("loading")} />
      ) : query.isError ? (
        <CardError
          message={t("error")}
          disabled={query.isFetching}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <RoleProfilesBody
          total={query.data.pagination.total}
          items={query.data.items}
        />
      )}
    </DashboardCard>
  );
}

function RoleProfilesBody({
  total,
  items,
}: {
  total: number;
  items: readonly RoleProfileSummary[];
}) {
  const t = useTranslations("candidate.dashboard.profiles");
  if (total === 0)
    return (
      <EmptyState
        variant="plain"
        icons={[FileText]}
        title={t("emptyTitle")}
        description={t("empty")}
        action={{
          label: t("add"),
          href: routes.roleProfiles.new,
          variant: "outline",
        }}
        className="min-h-40 px-0! py-2!"
      />
    );

  const pending = items.find((profile) => profile.status !== "confirmed");
  return (
    <div className="space-y-3">
      <p className="font-heading text-3xl leading-tight font-bold tabular-nums">
        {t("count", { count: total, countText: String(total) })}
      </p>
      {pending ? (
        <p className="text-sm text-muted-foreground">
          {t.rich("next", {
            status: t(`status.${pending.status}`),
            title: pending.title,
            name: (chunks) => (
              <span className="font-medium text-foreground">{chunks}</span>
            ),
          })}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{t("ready")}</p>
      )}
      <ul className="divide-y">
        {items.map((profile) => {
          const { icon: StatusIcon, className: badgeClass } =
            profileStatusMeta[profile.status];
          return (
            <li
              key={profile.id}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-1 text-sm"
            >
              <Link
                href={routes.roleProfiles.detail(profile.id)}
                className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center rounded-md px-1 -mx-1 font-medium underline-offset-4 outline-none transition-colors duration-150 hover:bg-muted/40 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="truncate">{profile.title}</span>
              </Link>
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
                  badgeClass,
                )}
              >
                <StatusIcon className="size-3 shrink-0" aria-hidden />
                {t(`status.${profile.status}`)}
              </span>
            </li>
          );
        })}
      </ul>
      <ArrowButton
        variant="link"
        className="px-0"
        href={routes.roleProfiles.root}
        label={t("manage")}
      />
    </div>
  );
}
