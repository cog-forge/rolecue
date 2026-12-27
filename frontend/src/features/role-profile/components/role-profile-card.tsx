"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowRight, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { routes } from "@/config/routes";
import { setupHref } from "@/features/interview-setup/lib/setup-params";
import { getRoadmap, roadmapKeys } from "@/features/roadmap/api/roadmap";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { seniorityLabel } from "../lib/labels";
import type { RoleSummary } from "../schemas/role-profile-schema";
import { RoleProfileStatus } from "./role-profile-status";

// One Role Profile and the one thing to do next with it. The whole card opens the profile; the button goes straight on.
export function RoleProfileCard({
  profile,
  userId,
  onDelete,
}: {
  profile: RoleSummary;
  userId: string;
  onDelete: (trigger: HTMLButtonElement) => void;
}) {
  const t = useTranslations("candidate.roleProfiles");
  const labels = useTranslations("candidate.roleProfiles.labels");
  const fmt = useFormatters();
  const confirmed = profile.status === "confirmed";
  const deleteLabel = t("library.deleteLabel", { title: profile.title });
  return (
    <li className="group relative flex min-w-0 flex-col gap-4 rounded-3xl bg-card p-5 shadow-card ring-1 ring-border/70 transition-[box-shadow,translate] duration-(--duration-fast) ease-(--ease-smooth-out) hover:-translate-y-0.5 hover:ring-brand-primary/40 has-[[data-card-link]:focus-visible]:ring-3 has-[[data-card-link]:focus-visible]:ring-ring/50 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      <div className="flex items-center justify-between gap-3">
        <RoleProfileStatus status={profile.status} />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="relative z-10 -my-2 -mr-2 size-11 text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
          aria-label={deleteLabel}
          title={deleteLabel}
          onClick={(event) => onDelete(event.currentTarget)}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
      <div className="min-w-0 space-y-1">
        <h2 className="text-xl leading-snug font-bold">
          <Link
            data-card-link
            href={routes.roleProfiles.detail(profile.id)}
            title={profile.title}
            className="line-clamp-2 cursor-pointer outline-none [overflow-wrap:anywhere] after:absolute after:inset-0 after:rounded-3xl"
          >
            {profile.title}
          </Link>
        </h2>
        <p className="flex flex-wrap gap-x-2 text-sm text-muted-foreground tabular-nums">
          <span>
            {profile.seniorityLevel
              ? seniorityLabel(labels, profile.seniorityLevel)
              : t("library.seniorityToReview")}
          </span>
          <span aria-hidden>·</span>
          <time dateTime={profile.createdAt}>
            {fmt.date(profile.createdAt, "dayMonthYear")}
          </time>
        </p>
      </div>
      <div className="min-h-10">
        {profile.status === "confirmed" ? (
          <RoadmapProgress profile={profile} userId={userId} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {t(`library.next.${profile.status}`)}
          </p>
        )}
      </div>
      <div className="mt-auto">
        <Button
          asChild
          variant={confirmed ? "default" : "outline"}
          className="relative z-10 h-11 gap-2 px-5"
        >
          <Link
            href={
              confirmed
                ? setupHref(routes.interviews.new.interviewer, {
                    roleProfileId: profile.id,
                  })
                : routes.roleProfiles.detail(profile.id)
            }
            aria-label={t("library.actionLabel", {
              action: t(`library.action.${profile.status}`),
              title: profile.title,
            })}
          >
            {t(`library.action.${profile.status}`)}
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      </div>
    </li>
  );
}

function RoadmapProgress({
  profile,
  userId,
}: {
  profile: RoleSummary;
  userId: string;
}) {
  const t = useTranslations("candidate.roadmapOverview");
  const roadmap = useQuery({
    queryKey: roadmapKeys.detail(userId, profile.id),
    queryFn: ({ signal }) => getRoadmap(profile.id, signal),
    retry: false,
  });
  // The card works without its progress, so a roadmap that is missing or still being made shows nothing.
  if (roadmap.data?.generation_status !== "ready" || !roadmap.data.total_items)
    return null;
  const { completed_items: count, total_items: total } = roadmap.data;
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground tabular-nums">
        {t("progress", { count, total })}
      </p>
      <Progress
        value={(count / total) * 100}
        aria-label={t("progressLabel", { title: profile.title })}
        className="h-2"
      />
    </div>
  );
}

export function RoleProfileCardsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className={roleProfileGrid}>
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          className="h-60 animate-pulse rounded-3xl bg-card shadow-card ring-1 ring-border/70 motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}

export const roleProfileGrid = "grid gap-4 sm:grid-cols-2 xl:grid-cols-3";
