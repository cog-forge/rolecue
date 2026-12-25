"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowRight, ListChecks, Pencil, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  getRoleProfile,
  roleProfileKeys,
} from "@/features/role-profile/api/requests";
import {
  proficiencyLabel,
  requirementLabel,
} from "@/features/role-profile/lib/labels";
import {
  isCustomTarget,
  isKnownTarget,
} from "@/features/role-profile/lib/targets";
import { setupHref } from "../lib/setup-params";
import { SetupHeader } from "./setup-header";

// The requirements of the selected Role Profile, read-only. They are edited on the profile
// itself, so this step only shows them and links there, keeping the wizard around the reader.
export function RequirementsStep({
  roleProfileId,
  focusItemId,
}: {
  roleProfileId: string;
  focusItemId?: string;
}) {
  const t = useTranslations("candidate.setup.requirements");
  const setup = useTranslations("candidate.setup");
  const labels = useTranslations("candidate.roleProfiles.labels");
  const user = useSessionUser();
  const profile = useQuery({
    queryKey: roleProfileKeys.detail(user.id, roleProfileId),
    queryFn: ({ signal }) => getRoleProfile(roleProfileId, signal),
    refetchOnMount: "always",
    retry: false,
  });
  const header = (
    <SetupHeader
      context={setup("context")}
      title={t("title")}
      description={t("intro")}
    />
  );
  if (profile.isPending)
    return (
      <section className="space-y-8" aria-busy="true">
        {header}
        <div role="status" className="space-y-3">
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-16 rounded-xl" />
          ))}
          <span className="sr-only">{t("loading")}</span>
        </div>
      </section>
    );
  if (profile.isError)
    return (
      <section className="space-y-8">
        {header}
        <ErrorState
          description={t("loadFailed")}
          onRetry={() => void profile.refetch()}
          retryLabel={t("tryAgain")}
          isRetrying={profile.isFetching}
        />
      </section>
    );
  const { requirements, title } = profile.data;
  const confirmed = profile.data.status === "confirmed";
  const edit = routes.roleProfiles.detailForPractice(roleProfileId);
  return (
    <section className="space-y-8">
      {header}
      <div className="space-y-4">
        <h2 className="flex flex-wrap items-center gap-2 text-xl leading-tight font-bold [overflow-wrap:anywhere]">
          {title}
          <span className="min-w-6 rounded-full bg-brand-secondary px-2 py-0.5 text-center text-xs font-semibold text-brand-secondary-foreground tabular-nums">
            {requirements.length}
          </span>
        </h2>
        {requirements.length === 0 ? (
          <EmptyState
            variant="dashed"
            icons={[ListChecks]}
            title={t("empty")}
            description=""
            action={{
              label: t("edit"),
              href: edit,
              icon: Pencil,
              variant: confirmed ? "outline" : "default",
            }}
            className="min-h-44 p-6"
          />
        ) : (
          <ul className="divide-y rounded-2xl bg-card shadow-card ring-1 ring-border/70">
            {requirements.map((item) => (
              <li
                key={`${item.kind}-${item.name}`}
                className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="font-medium break-words">{item.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {requirementLabel(labels, item)}
                  </p>
                </div>
                <Badge variant="secondary">
                  {isKnownTarget(item.target)
                    ? proficiencyLabel(labels, item.target)
                    : isCustomTarget(item)
                      ? labels("savedTarget")
                      : proficiencyLabel(labels, "Unspecified")}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!confirmed && (
        <p
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-border bg-(--rolecue-wash-pink) px-4 py-3 text-sm text-foreground"
        >
          <TriangleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-destructive"
          />
          <span>{t("notConfirmed")}</span>
        </p>
      )}
      {(requirements.length > 0 || confirmed) && (
        <div className="flex flex-wrap items-center gap-3">
          {requirements.length > 0 && (
            <Button
              asChild
              variant={confirmed ? "outline" : "default"}
              className="h-auto min-h-11 py-2 whitespace-normal"
            >
              <Link href={edit}>
                <Pencil aria-hidden="true" /> {t("edit")}
              </Link>
            </Button>
          )}
          {confirmed && (
            <Button asChild className="h-auto min-h-11 py-2 whitespace-normal">
              <Link
                href={setupHref(routes.interviews.new.setup, {
                  roleProfileId,
                  focusItemId,
                })}
              >
                {t("continue")} <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
