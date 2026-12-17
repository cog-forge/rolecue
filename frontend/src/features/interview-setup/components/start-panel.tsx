"use client";
import { QuotaDialog } from "@/features/quota/quota-dialog";
import { roomBackgrounds } from "@/features/interview/components/room-backgrounds";
import { markRoomStart } from "@/features/interview/session/room-entrance";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AiLoader } from "@/components/ui/ai-loader";
import { PracticeFocus } from "@/features/roadmap/components/practice-focus";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import type { InterviewSession } from "../api/start-session";
import { ErrorState } from "@/components/ui/error-state";

import { RoomLoading } from "@/features/interview/components/room-loading";
import { canRenderEnvironments } from "@/components/avatar-viewer/webgl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gooeyToast } from "goey-toast";
import { AlertCircle, ArrowRight } from "lucide-react";
import { CoinIcon } from "@/components/icons/coin-icon";
import { Button } from "@/components/ui/button";
import { MorphButton } from "@/components/ui/morph-button";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getWallet, walletKeys } from "@/features/billing/api/wallet";
import { AddCoinsDialog } from "@/features/billing/components/wallet-purchase";
import { candidateApplicationKeys } from "@/features/candidate/applications/api/applications";
import { historyKeys } from "@/features/history/api/history";
import { savedSetupKeys, type SavedSetup } from "../api/saved-setup";
import { interviewSetupKeys } from "../api/setup-catalog";
import {
  createInterviewSession,
  resumeInterviewSession,
  startBlockers,
  startFailure,
  type StartRequest,
} from "../api/start-session";
import { setupHref } from "../lib/setup-params";
import { describeStartFailure, type StartAction } from "../lib/start-errors";
import type { MicrophoneReadiness } from "./preflight-check";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { usePublicPricesState } from "@/lib/pricing/use-public-prices";
import { cn } from "@/lib/utils";

// What pressing the button does. A resume names the session the server already has; a new start
// names what to create. The plan, not the button, decides the price shown.
export type StartPlan =
  | { kind: "new"; request: StartRequest }
  | {
      kind: "resume";
      type: StartRequest["type"];
      sessionId: string;
      callout: ReactNode;
    };

const micHintKeys = {
  "not-ready": "notReady",
  muted: "muted",
  interrupted: "attention",
  error: "attention",
} as const satisfies Record<Exclude<MicrophoneReadiness, "ready">, string>;

const deniedCodes = new Set(["FORBIDDEN", "INVALID_TOKEN", "USER_INACTIVE"]);

export function StartPanel({
  plan,
  environment,
  readiness,
  setupReady,
  cameraReady,
  consentGiven,
  links,
  returnPath,
  children,
}: {
  plan: StartPlan;
  environment?: string | null;
  readiness: MicrophoneReadiness;
  /** The saved setup's readiness (KAN-231). `false` keeps Start off; omitted when resuming. */
  setupReady?: boolean;
  /** Recruitment only: the interview is recorded, so Start also needs a live camera. */
  cameraReady?: boolean;
  /** Recruitment only: the recording consent box is ticked (KAN-297). */
  consentGiven?: boolean;
  /** Where the error actions lead: the Role Profile (practice) or the Application (recruitment). */
  links: { roleProfileId?: string; applicationId?: string };
  /** The preflight URL, so PayOS brings the Candidate back here after buying coins. */
  returnPath: string;
  /** Extra facts for a new start (the recruitment deadline). */
  children?: ReactNode;
}) {
  const t = useTranslations("candidate.setup.startPanel");
  const tSetup = useTranslations("candidate.setup");
  const errorsT = useTranslations("candidate.setup.startErrors");
  const recordingT = useTranslations(
    "candidate.interviewRoom.recording.preflight",
  );
  const fmt = useFormatters();
  const user = useSessionUser();
  const router = useRouter();
  const cache = useQueryClient();
  const room = roomBackgrounds.find((item) => item.id === environment);
  const newRoom = plan.kind === "new" && room;
  useEffect(() => {
    if (!newRoom || !canRenderEnvironments()) return;
    void import("@/components/avatar-viewer/preload-room")
      .then(({ preloadRoom }) => preloadRoom(cache, newRoom.pack))
      .catch(() => {});
  }, [cache, newRoom]);
  const ids = useId();
  const [addingCoins, setAddingCoins] = useState(false);
  const [differentSession, setDifferentSession] =
    useState<InterviewSession | null>(null);
  const roadmapT = useTranslations("candidate.roadmap");
  // One Idempotency-Key per attempt: kept while a retry follows an ambiguous failure, replaced when
  // the request changes or a failure proves nothing was created. Memory only, never storage.
  const attempt = useRef<{ key: string; signature: string } | null>(null);
  const type = plan.kind === "new" ? plan.request.type : plan.type;
  const practice = type === "practice";
  // What a new practice session costs now; a free one (price 0) never asks for the wallet.
  const pricing = usePublicPricesState({
    enabled: plan.kind === "new" && practice,
  });
  const practiceCoins = pricing.prices.practice_coins;
  // Until the live price is known the panel does not decide between paid and free, and does not offer Start.
  const paid =
    plan.kind === "new" && practice && pricing.settled && practiceCoins > 0;
  const wallet = useQuery({
    queryKey: walletKeys.wallet(user.id),
    queryFn: ({ signal }) => getWallet(signal),
    enabled: paid,
    // The balance decides whether Start is offered, so it is always read fresh.
    refetchOnMount: "always",
    staleTime: 0,
  });

  const start = useMutation({
    mutationFn: async (current: StartPlan) => {
      if (current.kind === "resume")
        return {
          session: await resumeInterviewSession(current.sessionId),
          existing: false,
        };
      const signature = JSON.stringify(current.request);
      if (attempt.current?.signature !== signature)
        attempt.current = { key: crypto.randomUUID(), signature };
      const { session, created } = await createInterviewSession(
        current.request,
        attempt.current.key,
      );
      return { session, existing: !created };
    },
    onSuccess: ({ session, existing }, current) => {
      attempt.current = null;
      // Keep the returned session stable until the user chooses to continue. Refetching
      // setup first can replace this panel with its newly discovered resume state.
      if (
        existing &&
        current.kind === "new" &&
        current.request.type === "practice" &&
        session.focus_item_id !== (current.request.focusItemId ?? null)
      ) {
        setDifferentSession(session);
        return;
      }
      void cache.invalidateQueries({ queryKey: walletKeys.all(user.id) });
      void cache.invalidateQueries({ queryKey: historyKeys.all(user.id) });
      void cache.invalidateQueries({
        queryKey: interviewSetupKeys.unfinished(user.id),
      });
      void cache.invalidateQueries({
        queryKey: candidateApplicationKeys.all(user.id),
      });
      // A 200 to a new start is a session that already existed. It may be a replay of a start
      // that was charged, so nothing is said about coins.
      if (existing)
        gooeyToast.info(t("existing.title"), {
          description: t("existing.description"),
        });
      markRoomStart(
        cache,
        user.id,
        session.id,
        current.kind === "new" &&
          !existing &&
          session.completed_at === null &&
          !!room,
      );
      router.push(routes.interviews.room(session.id));
    },
    onError: (error) => {
      const failure = startFailure(error);
      if (!failure.confirmed) return;
      attempt.current = null;
      if (failure.code === "INSUFFICIENT_BALANCE")
        void cache.invalidateQueries({ queryKey: walletKeys.all(user.id) });
      if (
        failure.code === "INTERVIEW_COMPLETED" ||
        failure.code === "INTERVIEW_NOT_FOUND"
      )
        void cache.invalidateQueries({
          queryKey: interviewSetupKeys.unfinished(user.id),
        });
      if (type === "recruitment")
        void cache.invalidateQueries({
          queryKey: candidateApplicationKeys.all(user.id),
        });
      if (failure.code === "SETUP_NOT_READY") {
        // Show what the server just refused at once, in the setup's own blocker list, then read
        // the saved setup again so the page agrees with the server.
        const target =
          type === "practice" && links.roleProfileId
            ? ({
                mode: "practice",
                roleProfileId: links.roleProfileId,
              } as const)
            : type === "recruitment" && links.applicationId
              ? ({
                  mode: "recruitment",
                  applicationId: links.applicationId,
                } as const)
              : null;
        if (target) {
          const blockers = startBlockers(error);
          const key = savedSetupKeys.detail(user.id, target);
          if (blockers.length > 0)
            cache.setQueryData<SavedSetup>(
              key,
              (view) => view && { ...view, ready: false, blockers },
            );
          void cache.invalidateQueries({ queryKey: key });
        }
      }
      if (deniedCodes.has(failure.code))
        void cache.invalidateQueries({ queryKey: ["auth", "me"] });
    },
  });

  const balance = wallet.data?.balance;
  const short =
    paid && balance !== undefined && balance < practiceCoins
      ? practiceCoins - balance
      : 0;
  const walletBlocks =
    paid && (wallet.isPending || wallet.isError || short > 0);
  // A new practice start waits for the live price, so Start never shows a price that is about to change.
  const priceLoading = plan.kind === "new" && practice && !pricing.settled;
  const busy = start.isPending || start.isSuccess;
  const micReady = readiness === "ready";
  const cameraMissing = cameraReady === false;
  // Recruitment only: a recording needs the Candidate's consent, so Start waits for the ticked box.
  const consentMissing = consentGiven === false;
  const setupBlocked = setupReady === false;
  const disabled =
    busy ||
    !micReady ||
    setupBlocked ||
    cameraMissing ||
    consentMissing ||
    walletBlocks ||
    priceLoading;
  const failure = start.isError ? startFailure(start.error) : null;
  const problem = failure
    ? describeStartFailure(
        failure,
        {
          type,
          cost: practiceCoins,
          resume: plan.kind === "resume",
          focused:
            plan.kind === "new" &&
            plan.request.type === "practice" &&
            Boolean(plan.request.focusItemId),
          balance,
        },
        errorsT,
      )
    : null;
  const resume = plan.kind === "resume";
  const label = start.isSuccess
    ? t("label.opening")
    : start.isPending
      ? resume
        ? t("label.resuming")
        : t("label.starting")
      : resume
        ? tSetup("resume.action")
        : paid
          ? t("label.startPaid", { cost: fmt.coins(practiceCoins) })
          : t("label.start");
  const hint = !micReady
    ? t(`hint.${micHintKeys[readiness]}`)
    : setupBlocked
      ? t("hint.setup")
      : cameraMissing
        ? recordingT("startHint")
        : consentMissing
          ? recordingT("consent.startHint")
          : paid && wallet.isError
            ? t("hint.balance")
            : null;

  const dialog = (
    <Dialog
      open={Boolean(differentSession)}
      onOpenChange={(open) => {
        if (!open) {
          setDifferentSession(null);
          start.reset();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{roadmapT("resumeDifferentTitle")}</DialogTitle>
          <DialogDescription>{roadmapT("resumeDifferent")}</DialogDescription>
        </DialogHeader>
        {differentSession?.role_profile_id && (
          <PracticeFocus
            profileId={differentSession.role_profile_id}
            focusItemId={differentSession.focus_item_id}
          />
        )}
        <DialogFooter>
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => {
              setDifferentSession(null);
              start.reset();
            }}
          >
            {roadmapT("cancel")}
          </Button>
          <Button
            className="min-h-11"
            onClick={() => {
              if (differentSession)
                router.push(routes.interviews.room(differentSession.id));
            }}
          >
            {roadmapT("continueSession")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  const preparing =
    start.isPending &&
    plan.kind === "new" &&
    plan.request.type === "practice" &&
    Boolean(plan.request.focusItemId);
  const baseLabel = resume
    ? tSetup("resume.action")
    : paid
      ? t("label.startPaid", { cost: fmt.coins(practiceCoins) })
      : t("label.start");
  const startButton = (
    <MorphButton
      className={cn("w-full sm:w-auto", practice && "sm:min-w-60")}
      disabled={disabled}
      aria-describedby={hint ? `${ids}-hint` : undefined}
      onClick={() => start.mutate(plan)}
      label={baseLabel}
      busyLabel={resume ? t("label.resuming") : t("label.starting")}
      doneLabel={t("label.opening")}
      trailingIcon={ArrowRight}
      phase={
        start.isSuccess
          ? "done"
          : start.isPending
            ? "busy"
            : start.isError
              ? "error"
              : "idle"
      }
    />
  );
  const hintLine = (
    <p
      id={`${ids}-hint`}
      role="status"
      aria-live="polite"
      className="text-xs text-muted-foreground empty:sr-only"
    >
      {preparing ? null : busy ? label : hint}
    </p>
  );
  const startControl = (
    <div
      className={cn(
        "grid min-w-0 gap-1.5",
        practice && "sm:max-w-xs sm:justify-items-end sm:text-right",
      )}
    >
      {startButton}
      {hintLine}
    </div>
  );
  // Everything that needs a decision sits above the bar, in the normal flow; the bar itself only holds
  // the price, the balance and the one action, so it stays short and can stay in view.
  const notices = (
    <>
      {dialog}
      {newRoom && busy && !differentSession && !preparing && <RoomLoading />}
      {failure?.confirmed && failure.code === "LLM_BUDGET_EXCEEDED" && (
        <QuotaDialog />
      )}
      {problem && (
        <Problem
          message={problem.message}
          action={problem.action}
          links={links}
          onAddCoins={() => setAddingCoins(true)}
          onStartNew={() => start.reset()}
        />
      )}
      {preparing && (
        <AiLoader
          variant="compact"
          stage="processing"
          title={roadmapT("preparingQuestions")}
        />
      )}
    </>
  );
  const bar = (inner: ReactNode) => (
    <section
      aria-label={t("barLabel")}
      className={cn(
        "grid min-w-0 gap-3 rounded-2xl border bg-card p-4 sm:px-5",
        practice
          ? "sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
          : "sticky bottom-0 z-10 lg:static",
      )}
    >
      {inner}
      {startControl}
    </section>
  );

  if (plan.kind === "resume")
    return (
      <>
        {notices}
        {bar(plan.callout)}
      </>
    );

  return (
    <>
      {notices}
      {children}
      {paid && wallet.isError && (
        <ErrorState
          description={t("balanceFailed")}
          onRetry={() => void wallet.refetch()}
          retryLabel={tSetup("tryAgain")}
          isRetrying={wallet.isFetching}
        ></ErrorState>
      )}
      {short > 0 && !problem && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-(--rolecue-wash-pink) p-3.5 text-sm">
          <p className="flex items-center gap-2">
            <AlertCircle
              aria-hidden="true"
              className="size-4 shrink-0 text-destructive"
            />
            <span>
              {t.rich("needMore", {
                count: short,
                amount: (chunks) => (
                  <span className="font-semibold tabular-nums">{chunks}</span>
                ),
              })}
            </span>
          </p>
          <Button
            type="button"
            variant="outline"
            className="h-auto min-h-11 whitespace-normal py-2 bg-background"
            onClick={() => setAddingCoins(true)}
          >
            <CoinIcon className="size-4" /> {t("addCoins")}
          </Button>
        </div>
      )}
      {bar(
        paid ? (
          <dl className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <dt className="text-muted-foreground">{t("price")}</dt>
              <dd className="flex items-center gap-1.5 font-semibold tabular-nums">
                <CoinIcon className="size-4 shrink-0" />
                {fmt.coins(practiceCoins)}
              </dd>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
              <dt>{t("balance")}</dt>
              <dd className="font-medium tabular-nums [overflow-wrap:anywhere]">
                {wallet.isPending ? (
                  <Skeleton className="h-5 w-16" />
                ) : wallet.isError ? (
                  "—"
                ) : (
                  t("balanceValue", {
                    amount:
                      balance === undefined ? "" : fmt.coinAmount(balance),
                  })
                )}
              </dd>
            </div>
          </dl>
        ) : practice ? (
          // A free practice session costs nothing; the company does not pay for it. Until the live price is
          // known nothing is claimed, and resuming a session shows no price at all.
          plan.kind === "new" && pricing.settled ? (
            <p className="text-sm text-muted-foreground">
              {t("freePracticeNote")}
            </p>
          ) : (
            <span />
          )
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("recruitmentNote")}
          </p>
        ),
      )}

      {paid && (
        <AddCoinsDialog
          open={addingCoins}
          onOpenChange={setAddingCoins}
          userId={user.id}
          role="candidate"
          returnPath={returnPath}
        />
      )}
    </>
  );
}

function Problem({
  message,
  action,
  links: { roleProfileId, applicationId },
  onAddCoins,
  onStartNew,
}: {
  message: string;
  action: StartAction | null;
  links: { roleProfileId?: string; applicationId?: string };
  onAddCoins: () => void;
  onStartNew: () => void;
}) {
  const t = useTranslations("candidate.setup.startPanel.action");
  const tPanel = useTranslations("candidate.setup.startPanel");
  const link = (href: string, text: string) => (
    <Button
      asChild
      variant="outline"
      className="h-auto min-h-11 whitespace-normal py-2 bg-background"
    >
      <Link href={href}>{text}</Link>
    </Button>
  );
  let control: ReactNode = null;
  if (action === "add-coins")
    control = (
      <Button
        type="button"
        variant="outline"
        className="h-auto min-h-11 whitespace-normal py-2 bg-background"
        onClick={onAddCoins}
      >
        <CoinIcon className="size-4" /> {tPanel("addCoins")}
      </Button>
    );
  else if (action === "start-new")
    control = (
      <Button
        type="button"
        variant="outline"
        className="h-auto min-h-11 whitespace-normal py-2 bg-background"
        onClick={onStartNew}
      >
        {t("startNew")}
      </Button>
    );
  else if (action === "roadmap" && roleProfileId)
    control = (
      <div className="flex flex-wrap gap-2">
        {link(routes.roleProfiles.roadmap(roleProfileId), t("openRoadmap"))}
        {link(
          setupHref(routes.interviews.new.preflight, { roleProfileId }),
          t("practiceGenerally"),
        )}
      </div>
    );
  else if (action === "role-profile" && roleProfileId)
    control = link(routes.roleProfiles.detail(roleProfileId), t("openProfile"));
  else if (action === "setup")
    control = link(routes.interviews.new.setup, t("chooseProfile"));
  else if (action === "interviewer" && roleProfileId)
    control = link(
      setupHref(routes.interviews.new.interviewer, { roleProfileId }),
      t("changeInterviewer"),
    );
  else if (action === "application" && applicationId)
    control = link(routes.application(applicationId), t("backToApplication"));
  else if (action === "applications")
    control = link(routes.applications, t("backToApplications"));

  return (
    <Alert
      variant="destructive"
      className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm duration-(--duration-fast) ease-(--ease-smooth-out) animate-in fade-in slide-in-from-top-1 motion-reduce:animate-none"
    >
      <AlertDescription className="flex items-start gap-2">
        <AlertCircle
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-destructive"
        />
        {message}
      </AlertDescription>
      {control}
    </Alert>
  );
}
