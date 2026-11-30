"use client";

import { ArrowButton } from "@/components/ui/arrow-button";
import { useTranslations } from "next-intl";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { EmptyState } from "@/components/ui/empty-state";
import { FileText } from "lucide-react";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { dashboardKeys, listDashboardRoleProfiles } from "../api/dashboard";
import type { RoleProfileSummary } from "../schemas/dashboard-schema";
import { CardError, CardLoading, DashboardCard } from "./dashboard-card";

const PREVIEW_COUNT = 3;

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
      <p className="text-3xl font-semibold tracking-tight tabular-nums">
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
        {items.map((profile) => (
          <li
            key={profile.id}
            className="flex items-center justify-between gap-3 text-sm"
          >
            <Link
              href={routes.roleProfiles.detail(profile.id)}
              className="flex min-h-11 min-w-0 items-center rounded-md font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="truncate">{profile.title}</span>
            </Link>
            <span className="shrink-0 text-xs text-muted-foreground">
              {t(`status.${profile.status}`)}
            </span>
          </li>
        ))}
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
