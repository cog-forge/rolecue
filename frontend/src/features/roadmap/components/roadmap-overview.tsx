"use client";

import Link from "next/link";
import { CreateButton } from "@/components/ui/create-button";
import { useEffect, useRef, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  ArrowUpRight,
  ChartGantt,
  CircleCheck,
  Play,
  Target,
} from "lucide-react";
import { LoadingMorph } from "@/components/ui/loading-morph";
import { ErrorState } from "@/components/ui/error-state";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  listRoleProfiles,
  ROLE_PROFILES_PAGE_SIZE,
  roleProfileKeys,
} from "@/features/role-profile/api/requests";
import type { RoleSummary } from "@/features/role-profile/schemas/role-profile-schema";
import { setupHref } from "@/features/interview-setup/lib/setup-params";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { getRoadmap, roadmapKeys, type Roadmap } from "../api/roadmap";
import { roadmapPollInterval } from "../lib/use-roadmap";
import { nextPracticeTopic } from "../lib/next-practice";
import { TopicScore, TopicStatus } from "./topic-status";
import { RoadmapOverviewRow } from "./roadmap-overview-row";
import { RoadmapScoringNotice } from "./roadmap-scoring-notice";
import { RoadmapUpdateNotice } from "./roadmap-screen";
import { PageHeader } from "@/components/layout/page-header";
import { IconTile } from "@/components/ui/icon-tile";
import { SectionHeading } from "@/components/ui/section-heading";

export function RoadmapOverview() {
  const t = useTranslations("candidate.roadmapOverview");
  const common = useTranslations("common.actions");
  const errorMessage = useApiErrorMessage();
  const user = useSessionUser();
  const [offset, setOffset] = useState(0);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const phases = useRef(new Map<string, { name: string; since: number }>());
  const profiles = useQuery({
    queryKey: roleProfileKeys.list(user.id, offset),
    queryFn: ({ signal }) => listRoleProfiles(offset, signal),
    retry: false,
    refetchOnMount: "always",
  });
  const confirmed =
    profiles.data?.items.filter((profile) => profile.status === "confirmed") ??
    [];
  const roadmaps = useQueries({
    queries: confirmed.map((profile) => ({
      queryKey: roadmapKeys.detail(user.id, profile.id),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        getRoadmap(profile.id, signal),
      retry: false,
      staleTime: 0,
      refetchOnWindowFocus: true,
      refetchIntervalInBackground: false,
      refetchInterval: (query: {
        state: { data: Roadmap | undefined; error: Error | null };
      }) => {
        if (query.state.error) return false;
        const data = query.state.data;
        const name =
          data?.generation_status === "generating"
            ? "generating"
            : (data?.update_state ?? "");
        let phase = phases.current.get(profile.id);
        if (phase?.name !== name) {
          phase = { name, since: Date.now() };
          phases.current.set(profile.id, phase);
        }
        return roadmapPollInterval(data, Date.now() - phase.since);
      },
    })),
  });
  const [expired, setExpired] = useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );
  const generationClocks = confirmed
    .map((profile, index) =>
      roadmaps[index].data?.generation_status === "generating" &&
      !roadmaps[index].isError
        ? `${profile.id}:${roadmaps[index].dataUpdatedAt}`
        : "",
    )
    .filter(Boolean)
    .join("|");
  useEffect(() => {
    const timers = generationClocks
      .split("|")
      .filter(Boolean)
      .map((clock) => {
        const [id, stamp] = clock.split(":");
        const since = phases.current.get(id)?.since ?? Date.now();
        return setTimeout(
          () =>
            setExpired((previous) => new Map(previous).set(id, Number(stamp))),
          Math.max(0, 300_000 - (Date.now() - since)),
        );
      });
    return () => timers.forEach(clearTimeout);
  }, [generationClocks]);
  const ready = confirmed.flatMap((profile, index) => {
    const roadmap = roadmaps[index].data;
    return roadmap?.generation_status === "ready" && roadmap.items.length
      ? [{ profile, roadmap }]
      : [];
  });
  const recommendation =
    ready.find((entry) => nextPracticeTopic(entry.roadmap)) ?? ready[0];
  const loadingSuggestion =
    !recommendation && roadmaps.some((query) => query.isPending);
  const total = profiles.data?.pagination.total ?? 0;
  return (
    <section className="w-full space-y-6 pb-8">
      <PageHeader
        title={t("heading")}
        description={t("intro")}
        actions={
          <CreateButton
            variant="outline"
            href={routes.roleProfiles.new}
            label={t("createProfile")}
            className="h-11"
          />
        }
      />
      {profiles.isPending ? (
        <div role="status" aria-label={t("loading")} className="space-y-5">
          <Skeleton className="h-64 rounded-xl" />
          {[0, 1, 2].map((n) => (
            <Skeleton key={n} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : profiles.isError ? (
        <ErrorState
          description={errorMessage(profiles.error, t("loadFailed"))}
          onRetry={() => void profiles.refetch()}
          isRetrying={profiles.isFetching}
        />
      ) : !total ? (
        <EmptyState
          icons={[ChartGantt]}
          title={t("emptyTitle")}
          description={t("emptyDescription")}
        >
          <CreateButton
            href={routes.roleProfiles.new}
            label={t("createProfile")}
            className="mt-4 min-h-11 text-sm font-semibold"
          />
        </EmptyState>
      ) : (
        <>
          {ready.length > 0 && <RoadmapScoringNotice />}
          <section aria-labelledby="roadmap-next-title" className="space-y-3">
            <SectionHeading
              id="roadmap-next-title"
              icon={Play}
              title={t("continueTitle")}
            />
            {recommendation ? (
              <PracticeSuggestion {...recommendation} />
            ) : loadingSuggestion ? (
              <LoadingMorph label={t("loadingSuggestion")} variant="compact" />
            ) : (
              <EmptyState
                icons={[ChartGantt]}
                title={t("noReadyTitle")}
                description={t("noReadyDescription")}
                action={{
                  label: t("openProfiles"),
                  href: routes.roleProfiles.root,
                  variant: "outline",
                }}
              />
            )}
          </section>
          <section
            aria-labelledby="roadmap-library-title"
            className="space-y-3"
          >
            <SectionHeading
              id="roadmap-library-title"
              icon={ChartGantt}
              title={t("libraryTitle")}
              actions={
                <p className="text-sm text-muted-foreground">
                  {t("byProfile")}
                </p>
              }
            />
            {profiles.data?.items.length === 0 && (
              <EmptyState
                title={t("pageEmptyTitle")}
                description={t("pageEmptyDescription")}
              >
                <Button
                  variant="outline"
                  className="mt-4 min-h-11"
                  onClick={() => setOffset(0)}
                >
                  {t("firstPage")}
                </Button>
              </EmptyState>
            )}
            <ul
              className="divide-y overflow-hidden rounded-2xl bg-card shadow-card ring-1 ring-border/70"
              aria-label={t("libraryTitle")}
            >
              {profiles.data?.items.map((profile) => {
                const index = confirmed.findIndex(
                  (entry) => entry.id === profile.id,
                );
                const query = index >= 0 ? roadmaps[index] : undefined;
                const stalled =
                  query?.data?.generation_status === "generating" &&
                  expired.get(profile.id) === query.dataUpdatedAt;
                return (
                  <li
                    key={profile.id}
                    className="px-4 py-3 transition-colors duration-150 hover:bg-muted/30"
                  >
                    <RoadmapOverviewRow
                      open={previewId === profile.id}
                      onOpenChange={(open) =>
                        setPreviewId((previous) =>
                          open
                            ? profile.id
                            : previous === profile.id
                              ? null
                              : previous,
                        )
                      }
                      profile={profile}
                      query={query}
                      stalled={stalled}
                      onRetry={() => {
                        phases.current.delete(profile.id);
                        void query?.refetch();
                      }}
                    />
                  </li>
                );
              })}
            </ul>
            {total > ROLE_PROFILES_PAGE_SIZE &&
              Boolean(profiles.data?.items.length) && (
                <nav
                  aria-label={t("pagination")}
                  className="flex flex-wrap items-center justify-between gap-3"
                >
                  <p role="status" className="text-sm text-muted-foreground">
                    {t("page", {
                      current: Math.floor(offset / ROLE_PROFILES_PAGE_SIZE) + 1,
                      total: Math.ceil(total / ROLE_PROFILES_PAGE_SIZE),
                    })}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      className="min-h-11 "
                      disabled={offset === 0}
                      onClick={() =>
                        setOffset(Math.max(0, offset - ROLE_PROFILES_PAGE_SIZE))
                      }
                    >
                      {common("previous")}
                    </Button>
                    <Button
                      variant="outline"
                      className="min-h-11 "
                      disabled={offset + ROLE_PROFILES_PAGE_SIZE >= total}
                      onClick={() =>
                        setOffset(offset + ROLE_PROFILES_PAGE_SIZE)
                      }
                    >
                      {common("next")}
                    </Button>
                  </div>
                </nav>
              )}
          </section>
        </>
      )}
    </section>
  );
}

function PracticeSuggestion({
  profile,
  roadmap,
}: {
  profile: RoleSummary;
  roadmap: Roadmap;
}) {
  const t = useTranslations("candidate.roadmapOverview");
  const topicT = useTranslations("candidate.roadmap");
  const topic = nextPracticeTopic(roadmap);
  const generalHref = setupHref(routes.interviews.new.interviewer, {
    roleProfileId: profile.id,
  });
  const practiceHref = topic
    ? setupHref(routes.interviews.new.interviewer, {
        roleProfileId: profile.id,
        focusItemId: topic.id,
      })
    : generalHref;
  return (
    <div className="space-y-5 rounded-3xl bg-hero p-5 text-hero-foreground sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <IconTile
            icon={Target}
            tone="hero"
            size="xl"
            className="max-sm:hidden"
          />
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-medium text-hero-muted [overflow-wrap:anywhere]">
              {profile.title}
            </p>
            <h3 className="text-2xl leading-tight font-extrabold [overflow-wrap:anywhere] sm:text-3xl sm:leading-tight">
              {topic?.title ?? t("keepPracticing")}
            </h3>
          </div>
        </div>
        {topic ? (
          <TopicStatus item={topic} />
        ) : (
          <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-(--rolecue-status-on-bg) px-2.5 text-xs font-semibold text-(--rolecue-status-on-ink)">
            <CircleCheck aria-hidden="true" className="size-3.5 shrink-0" />
            {t("status.completed")}
          </span>
        )}
      </div>
      {topic ? (
        <div className="space-y-2 rounded-2xl bg-card p-4 text-card-foreground sm:p-5">
          <TopicScore
            item={topic}
            windowSize={roadmap.window_size}
            threshold={roadmap.achieved_threshold}
          />
          <p className="text-sm text-muted-foreground tabular-nums">
            {topicT("evidence", {
              count: topic.evidence_question_count,
              total: roadmap.window_size,
            })}
            {" · "}
            {t(
              topic.score !== null &&
                topic.evidence_question_count < roadmap.window_size
                ? "moreEvidence"
                : "focusHint",
            )}
          </p>
        </div>
      ) : (
        <p className="text-sm text-hero-muted">{t("completedHint")}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          asChild
          className="h-auto min-h-11 gap-2 px-5 py-2 whitespace-normal"
        >
          <Link href={practiceHref}>
            {topicT(topic ? "practiceTopic" : "practiceGeneral")}
            <ArrowRight
              className="motion-safe:transition-transform motion-safe:group-hover/button:translate-x-0.5"
              aria-hidden="true"
            />
          </Link>
        </Button>
        {topic && (
          <Button
            asChild
            variant="outline"
            className="h-auto min-h-11 px-5 py-2 whitespace-normal"
          >
            <Link href={generalHref}>{topicT("practiceGeneral")}</Link>
          </Button>
        )}
        <Button
          asChild
          variant="link"
          className="h-auto min-h-11 gap-2 px-3 py-2 whitespace-normal text-hero-foreground"
        >
          <Link href={routes.roleProfiles.roadmap(profile.id)}>
            {t("viewRoadmap")}
            <ArrowUpRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
      <RoadmapUpdateNotice roadmap={roadmap} />
    </div>
  );
}
