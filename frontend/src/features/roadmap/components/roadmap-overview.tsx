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
    <section className="mx-auto w-full max-w-6xl space-y-6 pb-8">
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-brand-primary/20 bg-gradient-to-r from-brand-secondary/70 to-card px-5 py-4">
        <div className="max-w-2xl space-y-1">
          <p className="flex items-center gap-2 text-xs font-semibold tracking-wide text-brand-primary-ink uppercase">
            <ChartGantt className="size-4" aria-hidden="true" />
            {t("eyebrow")}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("heading")}
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t("intro")}
          </p>
        </div>
        <CreateButton
          variant="outline"
          href={routes.roleProfiles.new}
          label={t("createProfile")}
          className="min-h-11 rounded-xl border-brand-primary/30 bg-brand-secondary/60 text-sm font-semibold text-brand-secondary-foreground hover:border-brand-primary/50 hover:bg-brand-secondary"
        />
      </header>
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
            className="mt-4 min-h-11 rounded-xl text-sm font-semibold"
          />
        </EmptyState>
      ) : (
        <>
          {ready.length > 0 && <RoadmapScoringNotice />}
          <section aria-labelledby="roadmap-next-title" className="space-y-3">
            <h2
              id="roadmap-next-title"
              className="flex items-center gap-2 text-base font-semibold"
            >
              <Play
                className="size-4 text-brand-primary-ink"
                aria-hidden="true"
              />
              {t("continueTitle")}
            </h2>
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
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2
                id="roadmap-library-title"
                className="text-base font-semibold"
              >
                {t("libraryTitle")}
              </h2>
              <p className="text-xs text-muted-foreground">{t("byProfile")}</p>
            </div>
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
              className="divide-y overflow-hidden rounded-xl border bg-card"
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
                      className="min-h-11 rounded-xl"
                      disabled={offset === 0}
                      onClick={() =>
                        setOffset(Math.max(0, offset - ROLE_PROFILES_PAGE_SIZE))
                      }
                    >
                      {common("previous")}
                    </Button>
                    <Button
                      variant="outline"
                      className="min-h-11 rounded-xl"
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
    <div className="space-y-3 rounded-xl border border-l-4 border-brand-primary/25 border-l-brand-primary bg-card p-4 text-card-foreground shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">
            {profile.title}
          </p>
          <h3 className="text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">
            {topic?.title ?? t("keepPracticing")}
          </h3>
        </div>
        {topic ? (
          <TopicStatus item={topic} />
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-(--rolecue-status-on-bg) px-2.5 py-0.5 text-xs font-medium text-(--rolecue-status-on-ink)">
            <CircleCheck aria-hidden="true" className="size-3.5 shrink-0" />
            {t("status.completed")}
          </span>
        )}
      </div>
      {topic ? (
        <div className="space-y-1">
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
          </p>
          <p className="text-sm text-muted-foreground">
            {t(
              topic.score !== null &&
                topic.evidence_question_count < roadmap.window_size
                ? "moreEvidence"
                : "focusHint",
            )}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("completedHint")}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          asChild
          className="h-auto min-h-11 gap-2 rounded-xl px-4 py-2 font-semibold whitespace-normal"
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
            className="h-auto min-h-11 rounded-xl px-4 py-2 whitespace-normal"
          >
            <Link href={generalHref}>{topicT("practiceGeneral")}</Link>
          </Button>
        )}
        <Button
          asChild
          variant="link"
          className="h-auto min-h-11 gap-2 rounded-xl px-3 py-2 whitespace-normal text-brand-primary-ink"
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
