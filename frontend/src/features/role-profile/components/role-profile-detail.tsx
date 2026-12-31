"use client";
import { ErrorState } from "@/components/ui/error-state";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { isAxiosError } from "axios";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { ArrowLeft, ArrowRight, FileText, MapIcon } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  awaitRoleConfirmation,
  confirmationInFlight,
  forgetConfirmation,
  rememberConfirmation,
} from "../api/confirmation";
import {
  analyzeRoleProfile,
  getRoleProfile,
  roleProfileKeys,
  saveRoleProfile,
} from "../api/requests";
import type { RoleProfile } from "../schemas/role-profile-schema";
import type { RoleReview } from "../schemas/role-review-schema";
import { useRoleError } from "../lib/use-role-error";
import { OriginalRoleDocument } from "./original-role-document";
import { RoleAnalysisStatus } from "./role-analysis-status";
import {
  RoleConfirmationProgress,
  type ConfirmationPhase,
} from "./role-confirmation-progress";
import { RoleProfileStatus } from "./role-profile-status";
import { RoleProfileSteps } from "./role-profile-steps";
import { RoleReviewForm } from "./role-review-form";
import { RoleReviewSummary } from "./role-review-summary";
import { seniorityLabel } from "../lib/labels";
import { setupHref } from "@/features/interview-setup/lib/setup-params";
import { useBreadcrumbLabel } from "@/components/layout/breadcrumb-labels";
import { PageHeader } from "@/components/layout/page-header";

type ReviewAction = {
  kind: "save" | "confirm";
  review: RoleReview;
};
const ANALYSIS_CHECK_MS = 4_000;
const ANALYSIS_CHECKS = 75;

export function RoleProfileDetail({
  id,
  forPractice = false,
}: {
  id: string;
  forPractice?: boolean;
}) {
  const t = useTranslations("candidate.roleProfiles.detail");
  const roadmapT = useTranslations("candidate.roadmap");
  const summaryT = useTranslations("candidate.roleProfiles.summary");
  const labels = useTranslations("candidate.roleProfiles.labels");
  const roleError = useRoleError();
  const user = useSessionUser();
  const cache = useQueryClient();
  const router = useRouter();
  const [openingRoadmap, openRoadmap] = useTransition();
  const [confirmationPhase, setConfirmationPhase] =
    useState<ConfirmationPhase>("saving");
  const key = roleProfileKeys.detail(user.id, id);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getRoleProfile(id, signal),
    refetchOnMount: "always",
    retry: false,
    // The page follows the analysis by itself, for five minutes; coming back to the tab checks again.
    refetchInterval: (current) =>
      current.state.data?.status === "analyzing" &&
      !current.state.error &&
      current.state.dataUpdateCount < ANALYSIS_CHECKS
        ? ANALYSIS_CHECK_MS
        : false,
    refetchOnWindowFocus: "always",
  });
  useBreadcrumbLabel(id, query.data?.title);
  const update = (profile: RoleProfile) => {
    cache.setQueryData(key, profile);
    void cache.invalidateQueries({ queryKey: roleProfileKeys.lists(user.id) });
  };
  // A reload aborts the request without an answer while the API keeps preparing: remember it until the API answers.
  const settleConfirmation = (error: unknown) => {
    if (!error || (isAxiosError(error) && error.response))
      forgetConfirmation(id);
  };
  const review = useMutation({
    mutationFn: async (action: ReviewAction) => {
      if (action.kind === "confirm") setConfirmationPhase("saving");
      const saved = await saveRoleProfile(id, action.review);
      if (saved.unrecognizedRequirements?.length)
        gooeyToast.warning(t("unrecognized.title"), {
          description: t("unrecognized.description", {
            names: saved.unrecognizedRequirements.join(", "),
          }),
        });
      if (action.kind === "save") return saved;
      update(saved);
      setConfirmationPhase("waiting");
      rememberConfirmation(id);
      const confirmed = await awaitRoleConfirmation(id, setConfirmationPhase);
      setConfirmationPhase("ready");
      return confirmed;
    },
    onSuccess: update,
    onError: () => {
      void query.refetch();
    },
    onSettled: (_data, error) => settleConfirmation(error),
  });
  const continueAfterConfirmation = () =>
    openRoadmap(() =>
      router.push(
        forPractice
          ? setupHref(routes.interviews.new.interviewer, {
              roleProfileId: id,
            })
          : routes.roleProfiles.roadmap(id),
      ),
    );
  // This tab started a confirmation and was reloaded before it finished: the API is still preparing the roadmap.
  const resume = useMutation({
    mutationFn: async () => {
      setConfirmationPhase("waiting");
      const confirmed = await awaitRoleConfirmation(id, setConfirmationPhase);
      setConfirmationPhase("ready");
      return confirmed;
    },
    onSuccess: (confirmed) => {
      update(confirmed);
      continueAfterConfirmation();
    },
    onError: () => {
      void query.refetch();
    },
    onSettled: (_data, error) => settleConfirmation(error),
  });
  const { mutate: resumeConfirmation } = resume;
  const resumed = useRef(false);
  // The job description this profile came from; the first step of the bar opens it again.
  const sourceRef = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState("");
  const status = query.data?.status;
  useEffect(() => {
    if (!status || resumed.current) return;
    if (status !== "review") {
      forgetConfirmation(id);
      return;
    }
    if (!confirmationInFlight(id)) return;
    resumed.current = true;
    resumeConfirmation();
  }, [id, status, resumeConfirmation]);
  const prepare = useMutation({
    mutationFn: () => analyzeRoleProfile(id),
    onSuccess: update,
    onError: () => {
      void query.refetch();
    },
  });
  const busy = review.isPending || prepare.isPending || resume.isPending;
  const waitingForRoadmap =
    (review.isPending && review.variables.kind === "confirm") ||
    resume.isPending ||
    openingRoadmap;
  const profile = query.data;
  const error = review.error ?? prepare.error;
  const staleReview =
    isAxiosError(review.error) && review.error.response?.status === 409;
  if (query.isPending)
    return (
      <div
        role="status"
        aria-label={t("loading")}
        className="w-full space-y-6"
        aria-busy="true"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <Skeleton className="h-5 w-28 rounded-md" />
            <Skeleton className="h-6 w-24 rounded-full" />
          </div>
          <Skeleton className="h-9 w-2/3 rounded-lg" />
          <Skeleton className="h-4 w-1/2 rounded-md" />
        </div>
        <div className="grid max-w-lg grid-cols-3 gap-3">
          {[0, 1, 2].map((step) => (
            <Skeleton key={step} className="h-8 rounded-lg" />
          ))}
        </div>
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_17rem]">
          <Skeleton className="h-80 rounded-3xl" />
          <Skeleton className="h-44 rounded-2xl" />
        </div>
      </div>
    );
  const denied =
    isAxiosError(query.error) &&
    [401, 403, 404].includes(query.error.response?.status ?? 0);
  if (!profile || denied)
    return (
      <section className="w-full space-y-5">
        <PageHeader
          back={{ href: routes.roleProfiles.root, label: t("back") }}
          title={t("heading")}
        />
        <ErrorState
          description={roleError(query.error)}
          onRetry={() => void query.refetch()}
          retryLabel={t("retry")}
          isRetrying={query.isFetching}
        >
          <Button asChild variant="outline" className="min-h-11">
            <Link href={routes.roleProfiles.root}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t("backToLibrary")}
            </Link>
          </Button>
        </ErrorState>
      </section>
    );
  const reviewing = profile.status === "review";
  const analysis = profile.status === "draft" || profile.status === "analyzing";
  const running = profile.status === "analyzing";
  const confirmed = !reviewing && !analysis;
  const original = (
    <div
      ref={reviewing ? undefined : sourceRef}
      className="min-w-0 scroll-mt-6 space-y-3"
    >
      <Accordion
        type="single"
        collapsible
        value={source}
        onValueChange={setSource}
        className="rounded-xl bg-muted px-3"
      >
        <AccordionItem value="original">
          <AccordionTrigger className="min-h-12 items-center justify-start gap-2.5 px-2">
            <FileText
              className="size-4 shrink-0 text-rolecue-brand"
              aria-hidden="true"
            />
            {t("originalTitle")}
          </AccordionTrigger>
          <AccordionContent className="px-2 pb-4">
            <p className="max-h-96 overflow-auto leading-relaxed wrap-anywhere whitespace-pre-wrap text-muted-foreground">
              {profile.rawText || t("originalMissing")}
            </p>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      <OriginalRoleDocument profile={profile} />
    </div>
  );
  // Keep the review mounted so a failed confirmation can restore the candidate’s edits.
  const details = (
    <section hidden={waitingForRoadmap} className="w-full space-y-7">
      <PageHeader
        back={{ href: routes.roleProfiles.root, label: t("back") }}
        title={
          confirmed
            ? profile.title
            : t(`title.${reviewing ? "review" : "analysis"}`)
        }
        meta={
          <>
            {/* The step bar already says that the review is next; the status card below already shows analyzing. */}
            {!reviewing && !running && (
              <RoleProfileStatus status={profile.status} />
            )}
            {confirmed && profile.seniorityLevel && (
              <Badge variant="secondary">
                {seniorityLabel(labels, profile.seniorityLevel)}
              </Badge>
            )}
          </>
        }
        description={analysis ? t("description.analysis") : undefined}
        actions={
          confirmed && (
            <>
              <Button
                asChild
                variant="outline"
                className="h-auto min-h-11 px-5 py-2 whitespace-normal"
              >
                <Link href={routes.roleProfiles.roadmap(id)}>
                  <MapIcon
                    className="text-brand-primary-ink"
                    aria-hidden="true"
                  />
                  {roadmapT("openRoadmap")}
                </Link>
              </Button>
              <Button
                asChild
                className="h-auto min-h-11 px-5 py-2 whitespace-normal"
              >
                <Link
                  href={setupHref(routes.interviews.new.interviewer, {
                    roleProfileId: id,
                  })}
                >
                  {summaryT("continue")}
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            </>
          )
        }
      />
      {!confirmed && (
        <RoleProfileSteps
          current={reviewing ? "review" : "input"}
          onOpenSource={() => {
            setSource("original");
            sourceRef.current?.scrollIntoView({
              block: "nearest",
              behavior: "smooth",
            });
          }}
        />
      )}
      {query.error && (
        <ErrorState
          variant="compact"
          description={t("refreshFailed")}
          onRetry={() => void query.refetch()}
          isRetrying={query.isFetching}
        />
      )}
      {(!reviewing || staleReview) && error && (
        <ErrorState variant="compact" description={roleError(error)} />
      )}
      {reviewing && resume.error && (
        <ErrorState variant="compact" description={roleError(resume.error)} />
      )}
      {reviewing ? (
        <RoleReviewForm
          key={profile.id}
          profile={profile}
          busy={busy}
          sourceRef={sourceRef}
          sourceOpen={source === "original"}
          onSourceOpenChange={(next) => setSource(next ? "original" : "")}
          onSave={(values) =>
            review.mutateAsync({
              kind: "save",
              review: values,
            })
          }
          onConfirm={(values) =>
            review.mutateAsync(
              { kind: "confirm", review: values },
              { onSuccess: continueAfterConfirmation },
            )
          }
        />
      ) : analysis ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl bg-hero px-5 py-4 text-hero-foreground">
          <div className="min-w-0 flex-1 basis-64 space-y-0.5">
            {prepare.isPending || running ? (
              <RoleAnalysisStatus>{t("analyzing")}</RoleAnalysisStatus>
            ) : (
              <p role="status" className="text-sm font-medium">
                {prepare.isError ? t("analysisFailed") : t("ready")}
              </p>
            )}
            <p className="text-xs text-hero-muted">{t("retryHint")}</p>
          </div>
          <Button
            disabled={busy}
            className="h-auto min-h-11 gap-2 px-4 py-2 font-semibold whitespace-normal shadow-sm"
            onClick={() => prepare.mutate()}
          >
            {running ? t("retryAnalysis") : t("analyze")}
            {!busy && (
              <ArrowRight
                className="motion-safe:transition-transform motion-safe:group-hover/button:translate-x-0.5"
                aria-hidden="true"
              />
            )}
          </Button>
        </div>
      ) : (
        <RoleReviewSummary profile={profile} embedded />
      )}
      {!reviewing && original}
    </section>
  );
  return (
    <>
      {details}
      {waitingForRoadmap && (
        <RoleConfirmationProgress
          phase={confirmationPhase}
          profileTitle={review.variables?.review.title ?? profile.title}
        />
      )}
    </>
  );
}
