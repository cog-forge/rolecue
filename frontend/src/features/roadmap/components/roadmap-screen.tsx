"use client";
import { RotateButton } from "@/components/ui/rotate-button";
import { CreateButton } from "@/components/ui/create-button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { readApiError } from "@/lib/i18n/api-errors";
import {
  AlertTriangle,
  ArrowLeft,
  ChartGantt,
  Clock,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  getRoleProfile,
  roleProfileKeys,
} from "@/features/role-profile/api/requests";
import { setupHref } from "@/features/interview-setup/lib/setup-params";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { prepareRoadmap, roadmapKeys, type Roadmap } from "../api/roadmap";
import { useRoadmap } from "../lib/use-roadmap";
import { RoadmapGantt } from "./roadmap-gantt";
import { RoadmapScoringNotice } from "./roadmap-scoring-notice";

function errorCode(error: unknown) {
  return readApiError(error).code;
}
export function RoadmapUpdateNotice({ roadmap }: { roadmap: Roadmap }) {
  const t = useTranslations("candidate.roadmap");
  if (roadmap.update_state === "up_to_date") return null;
  const Icon = roadmap.update_state === "delayed" ? AlertTriangle : Clock;
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-xl border border-brand-primary/25 bg-brand-secondary/40 px-4 py-3 text-sm leading-relaxed text-foreground"
    >
      <Icon
        className="mt-0.5 size-4 shrink-0 text-brand-primary-ink"
        aria-hidden="true"
      />
      <p>
        {t(`update.${roadmap.update_state}`, {
          count: roadmap.pending_result_count,
        })}
      </p>
    </div>
  );
}
export function RoadmapScreen({ profileId }: { profileId: string }) {
  const t = useTranslations("candidate.roadmap");
  const user = useSessionUser();
  const cache = useQueryClient();
  const fmt = useFormatters();
  const errorMessage = useApiErrorMessage();
  const [confirming, setConfirming] = useState(false);
  const [generationBlocked, setGenerationBlocked] = useState(false);
  const prepare = useMutation({
    mutationFn: (action: "retry" | "regenerate") =>
      prepareRoadmap(profileId, action),
    onSettled: () => {
      setConfirming(false);
      void cache.invalidateQueries({
        queryKey: roadmapKeys.all(user.id, profileId),
      });
    },
    onError: (error) => {
      if (errorCode(error) === "ROADMAP_REGENERATE_NOT_ALLOWED")
        setGenerationBlocked(true);
    },
  });
  const query = useRoadmap(user.id, profileId, prepare.isPending);
  const profile = useQuery({
    queryKey: roleProfileKeys.detail(user.id, profileId),
    queryFn: ({ signal }) => getRoleProfile(profileId, signal),
    retry: false,
  });
  const data = query.data;
  const code = errorCode(prepare.error) ?? errorCode(query.error);
  const legacy =
    code === "ROADMAP_NOT_RETRYABLE" ||
    (data?.generation_status === "pending" && data.practice_started);
  const missing = code === "JD_NOT_FOUND";
  const denied = code === "FORBIDDEN" || code === "INVALID_TOKEN";
  const ready = data?.generation_status === "ready";
  const running =
    prepare.isPending ||
    (data?.generation_status === "generating" && !query.generationTimedOut);
  const canPrepare =
    profile.data?.status === "confirmed" &&
    !legacy &&
    !generationBlocked &&
    !denied &&
    !missing;
  return (
    <section className="mx-auto w-full max-w-6xl space-y-7 pb-8">
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <Link
            href={routes.roleProfiles.detail(profileId)}
            className="group inline-flex min-h-11 items-center gap-2 rounded-lg text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft
              className="size-4 motion-safe:transition-transform motion-safe:group-hover:-translate-x-0.5"
              aria-hidden="true"
            />
            {t("backToProfile")}
          </Link>
          <Button
            type="button"
            variant="ghost"
            className="h-auto min-h-11 min-w-11 rounded-xl px-3 py-2 text-muted-foreground"
            aria-label={t("refresh")}
            title={t("refresh")}
            disabled={running || query.isFetching}
            aria-busy={query.isFetching}
            onClick={() => {
              prepare.reset();
              void query.refetch();
            }}
          >
            <RefreshCw
              className={
                query.isFetching ? "motion-safe:animate-spin" : undefined
              }
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{t("refresh")}</span>
          </Button>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
          {t("heading")}
        </h1>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {profile.data?.title && (
            <p className="flex min-w-0 flex-1 items-start gap-2 text-sm wrap-anywhere text-muted-foreground">
              <ChartGantt
                className="mt-0.5 size-4 shrink-0 text-brand-primary-ink"
                aria-hidden="true"
              />
              {profile.data.title}
            </p>
          )}
          {ready && !running && (
            <Button
              asChild
              variant="outline"
              className="ms-auto h-auto min-h-11 rounded-xl px-4 py-2 whitespace-normal"
            >
              <Link
                href={setupHref(routes.interviews.new.interviewer, {
                  roleProfileId: profileId,
                })}
              >
                {t("practiceGeneral")}
              </Link>
            </Button>
          )}
        </div>
      </header>
      {query.isPending && !data ? (
        <div role="status" aria-busy="true" className="space-y-4">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
          <span className="sr-only">{t("loading")}</span>
        </div>
      ) : missing || denied ? (
        <ErrorState
          variant="compact"
          description={errorMessage(query.error, t("loadFailed"))}
        >
          <Button asChild variant="outline" className="min-h-11">
            <Link href={denied ? routes.login : routes.roleProfiles.root}>
              {t(denied ? "signIn" : "backToLibrary")}
            </Link>
          </Button>
        </ErrorState>
      ) : !data && query.isError ? (
        <ErrorState
          description={errorMessage(query.error, t("loadFailed"))}
          onRetry={() => void query.refetch()}
          isRetrying={query.isFetching}
          retryLabel={t("retry")}
        />
      ) : legacy ? (
        <div className="space-y-4 rounded-xl border bg-card p-5 sm:p-6">
          <h2 className="text-lg font-semibold">{t("legacyTitle")}</h2>
          <p className="max-w-xl text-sm text-muted-foreground">
            {t("legacyDescription")}
          </p>
          <CreateButton
            href={routes.roleProfiles.new}
            label={t("createProfile")}
          />
        </div>
      ) : (
        <>
          {(query.error || prepare.error) && code !== "ROADMAP_GENERATING" && (
            <ErrorState
              variant="compact"
              description={errorMessage(
                prepare.error ?? query.error,
                t("loadFailed"),
              )}
            />
          )}
          {running ? (
            <div
              role="status"
              aria-live="polite"
              className="flex items-start gap-3 rounded-xl border border-brand-primary/20 bg-brand-secondary/35 p-4 sm:p-5"
            >
              <span
                className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-secondary text-brand-primary-ink"
                aria-hidden="true"
              >
                <LoaderCircle className="size-5 motion-safe:animate-spin" />
              </span>
              <div className="space-y-1">
                <h2 className="font-semibold">{t("preparingTitle")}</h2>
                <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
                  {t("preparingDescription")}
                </p>
              </div>
            </div>
          ) : !ready ? (
            query.generationTimedOut || data?.generation_status === "failed" ? (
              <ErrorState
                title={t(
                  query.generationTimedOut ? "stalledTitle" : "failedTitle",
                )}
                description={t(
                  query.generationTimedOut
                    ? "stalledDescription"
                    : "failedDescription",
                )}
                onRetry={
                  canPrepare && data ? () => prepare.mutate("retry") : undefined
                }
                retryLabel={t("prepare")}
                isRetrying={prepare.isPending}
              />
            ) : (
              <EmptyState
                icons={[ChartGantt]}
                title={t("pendingTitle")}
                description={t("pendingDescription")}
              >
                {canPrepare && data && (
                  <Button
                    className="mt-4 min-h-11"
                    onClick={() => prepare.mutate("retry")}
                  >
                    <RotateCcw aria-hidden="true" />
                    {t("prepare")}
                  </Button>
                )}
                {profile.data && profile.data.status !== "confirmed" && (
                  <Button asChild className="mt-4 min-h-11">
                    <Link href={routes.roleProfiles.detail(profileId)}>
                      {t("confirmRequirements")}
                    </Link>
                  </Button>
                )}
              </EmptyState>
            )
          ) : (
            data && (
              <>
                <RoadmapUpdateNotice roadmap={data} />
                {data.items.length ? (
                  <>
                    <div className="grid gap-6 border-y py-6 sm:grid-cols-[1fr_auto] sm:items-center">
                      <div>
                        <div className="mb-3 flex items-end justify-between gap-3">
                          <p className="text-sm font-medium">
                            {t("progress", {
                              count: data.completed_items,
                              total: data.total_items,
                            })}
                          </p>
                          <span className="text-2xl font-semibold tracking-tight tabular-nums">
                            {data.progress_percent === null
                              ? "—"
                              : fmt.percent(data.progress_percent)}
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label={t("progressLabel")}
                          aria-valuenow={data.progress_percent ?? undefined}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="h-1.5 overflow-hidden rounded-full bg-muted"
                        >
                          <div
                            style={{ width: `${data.progress_percent ?? 0}%` }}
                            className="h-full rounded-full bg-brand-primary transition-[width] duration-(--duration-slow) motion-reduce:transition-none"
                          />
                        </div>
                      </div>
                      <p className="max-w-64 text-xs leading-relaxed text-muted-foreground">
                        {t("progressMeaning")}
                      </p>
                    </div>
                    <RoadmapGantt
                      key={data.items.map((item) => item.id).join()}
                      roadmap={data}
                    />
                  </>
                ) : (
                  <EmptyState
                    icons={[ChartGantt]}
                    title={t("emptyTitle")}
                    description={t("emptyDescription")}
                    action={{
                      label: t("practiceGeneral"),
                      href: setupHref(routes.interviews.new.interviewer, {
                        roleProfileId: profileId,
                      }),
                    }}
                    secondaryAction={
                      !data.practice_started && !generationBlocked
                        ? {
                            label: t("regenerate"),
                            onClick: () => setConfirming(true),
                            icon: RotateCcw,
                            variant: "outline",
                          }
                        : undefined
                    }
                  />
                )}
                <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_17rem] xl:gap-5">
                  <div className="min-w-0 space-y-3">
                    <Accordion
                      type="single"
                      collapsible
                      className="rounded-xl border bg-card px-4"
                    >
                      <AccordionItem value="rules">
                        <AccordionTrigger className="min-h-12 items-center px-1">
                          {t("rulesTitle")}
                        </AccordionTrigger>
                        <AccordionContent className="space-y-2 px-1 pb-4 text-sm leading-relaxed text-muted-foreground">
                          <p>
                            {t("rules", {
                              count: data.window_size,
                              threshold: data.achieved_threshold,
                            })}
                          </p>
                        </AccordionContent>
                      </AccordionItem>
                    </Accordion>
                    <RoadmapScoringNotice />
                  </div>
                  {!data.practice_started && !generationBlocked && (
                    <RotateButton
                      variant="ghost"
                      icon={RotateCcw}
                      className="h-auto min-h-11 justify-self-start rounded-xl py-2 whitespace-normal"
                      label={t("regenerate")}
                      onClick={() => setConfirming(true)}
                    />
                  )}
                </div>
              </>
            )
          )}
        </>
      )}
      <Dialog
        open={confirming}
        onOpenChange={(open) => {
          if (!prepare.isPending) setConfirming(open);
        }}
      >
        <DialogContent showCloseButton={!prepare.isPending}>
          <DialogHeader>
            <DialogTitle>
              {profile.data?.title
                ? t("regenerateTitleNamed", { title: profile.data.title })
                : t("regenerateTitle")}
            </DialogTitle>
            <DialogDescription>{t("regenerateDescription")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              className="min-h-11"
              disabled={prepare.isPending}
              onClick={() => setConfirming(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              className="min-h-11"
              disabled={prepare.isPending}
              aria-busy={prepare.isPending}
              onClick={() => prepare.mutate("regenerate")}
            >
              {prepare.isPending && (
                <LoaderCircle
                  className="motion-safe:animate-spin"
                  aria-hidden="true"
                />
              )}
              {t("regenerate")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
