"use client";
import { ErrorState } from "@/components/ui/error-state";

import Link from "next/link";
import { routes } from "@/config/routes";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gooeyToast } from "goey-toast";
import {
  BadgeCheck,
  Coins,
  LoaderCircle,
  PlayCircle,
  Ticket,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { dashboardKeys } from "@/features/recruiter/dashboard/api/dashboard";
import {
  applicationKeys,
  listPostingApplications,
} from "@/features/recruiter/applications/api/applications";
import { defaultApplicationFilters } from "@/features/recruiter/applications/utils/application-filters";
import { getWallet, walletKeys } from "@/features/billing/api/wallet";
import { AddCoinsDialog } from "@/features/billing/components/wallet-purchase";
import { jobPostingKeys } from "@/features/recruiter/job-postings/api/job-postings";
import { Notice } from "@/features/recruiter/job-postings/components/notice";
import {
  apiError,
  isAccessDenied,
} from "@/features/recruiter/job-postings/utils/api-error";
import {
  capacityKeys,
  closeIntake,
  fundCapacity,
  getCapacity,
} from "../api/capacity";
import type { CapacityState } from "../schemas/capacity-schema";
import { capacityErrorMessage } from "../utils/capacity-errors";
import { CloseIntakeDialog } from "./close-intake-dialog";
import { FundCapacityForm } from "./fund-capacity-form";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useTranslations } from "next-intl";

// Codes that mean the shown capacity is out of date: reload it so the screen shows the server's truth.
const staleFundingCodes = new Set([
  "INTAKE_NOT_OPEN",
  "INTERVIEW_CAPACITY_ALREADY_FUNDED",
]);

// The Recruiter's view of one posting's interview capacity. Submitted CVs are shown apart from the
// slots: a submission never uses a slot, only an approval does.
export function CapacityPanel({ postingId }: { postingId: string }) {
  const fmt = useFormatters();
  const t = useTranslations("recruiter.capacity");
  const tCommon = useTranslations("common");
  const errorsT = useTranslations("errors");
  const user = useSessionUser();
  const cache = useQueryClient();
  const key = capacityKeys.detail(user.id, postingId);
  const [closeOpen, setCloseOpen] = useState(false);
  const [pendingFundSlots, setPendingFundSlots] = useState<number | null>(null);
  const [addingCoins, setAddingCoins] = useState(false);

  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getCapacity(postingId, signal),
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const wallet = useQuery({
    queryKey: walletKeys.wallet(user.id),
    queryFn: ({ signal }) => getWallet(signal),
    enabled: query.data?.posting_status === "open" && !query.data.funded,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const state = query.data;
  // Pending and rejected postings take no applications, so there is nothing to count.
  const takesApplications =
    state !== undefined &&
    state.posting_status !== "pending" &&
    state.posting_status !== "rejected";
  const submitted = useQuery({
    // Same key as the applications list with its default filters, so the two share one request.
    queryKey: applicationKeys.posting(
      user.id,
      postingId,
      defaultApplicationFilters,
    ),
    queryFn: ({ signal }) =>
      listPostingApplications(postingId, defaultApplicationFilters, signal),
    enabled: takesApplications,
    retry: false,
  });

  const refreshPosting = () => {
    void cache.invalidateQueries({
      queryKey: jobPostingKeys.detail(user.id, postingId),
    });
  };

  const fund = useMutation({
    mutationFn: (slots: number) => fundCapacity(postingId, slots),
    retry: false,
    onSuccess: (funded) => {
      setPendingFundSlots(null);
      cache.setQueryData<CapacityState>(key, funded);
      refreshPosting();
      void cache.invalidateQueries({
        queryKey: jobPostingKeys.lists(user.id),
      });
      void cache.invalidateQueries({ queryKey: dashboardKeys.all(user.id) });
      void cache.invalidateQueries({
        queryKey: applicationKeys.postingOptions(user.id),
      });
      // Funding spends coins, so the wallet balance in the header is stale until it is refetched.
      void cache.invalidateQueries({ queryKey: walletKeys.all(user.id) });
      gooeyToast.success(
        t("fund.toast", { slots: funded.interview_slot ?? 0 }),
        {
          description: t("fund.toastDescription"),
        },
      );
    },
    onError: (failure) => {
      setPendingFundSlots(null);
      if (isAccessDenied(failure))
        void cache.invalidateQueries({ queryKey: ["auth", "me"] });
      const { code } = apiError(failure);
      if (code && staleFundingCodes.has(code))
        void cache.invalidateQueries({ queryKey: key });
    },
  });

  const close = useMutation({
    mutationFn: () => closeIntake(postingId),
    retry: false,
    onSuccess: () => {
      setCloseOpen(false);
      void cache.invalidateQueries({ queryKey: key });
      refreshPosting();
      void cache.invalidateQueries({
        queryKey: jobPostingKeys.lists(user.id),
      });
      void cache.invalidateQueries({ queryKey: applicationKeys.all(user.id) });
      void cache.invalidateQueries({ queryKey: dashboardKeys.all(user.id) });
      // Closing can end the posting and return unused slots to the wallet.
      void cache.invalidateQueries({ queryKey: walletKeys.all(user.id) });
      gooeyToast.success(t("intake.closedToast"), {
        description: t("intake.closedToastDescription"),
      });
    },
    onError: (failure) => {
      if (isAccessDenied(failure))
        void cache.invalidateQueries({ queryKey: ["auth", "me"] });
      // Any refusal may mean the posting moved on; reload it so the dialog shows the current state.
      void cache.invalidateQueries({ queryKey: key });
    },
  });

  if (query.isPending)
    return (
      <Card>
        <CardContent role="status" className="space-y-3 pt-6">
          <Skeleton className="h-6 w-1/3 rounded-md" />
          <Skeleton className="h-24 rounded-xl" />
          <span className="sr-only">{t("loading")}</span>
        </CardContent>
      </Card>
    );
  if (query.isError)
    return (
      <CapacityLoadError
        error={query.error}
        retrying={query.isFetching}
        onRetry={() => void query.refetch()}
      />
    );

  const posting = query.data;
  const open = posting.posting_status === "open";
  const closed = posting.posting_status === "closed";
  const needsFunding = open && !posting.funded;
  const preApproval =
    posting.posting_status === "pending" ||
    posting.posting_status === "rejected";
  const utilizationPct =
    posting.funded && posting.interview_slot && posting.interview_slot > 0
      ? Math.min(
          100,
          Math.round((posting.cv_approvals / posting.interview_slot) * 100),
        )
      : 0;

  return (
    <Card
      id="interview-capacity"
      className={cn(
        needsFunding &&
          "border-amber-500/45 bg-amber-500/[0.04] ring-1 ring-amber-500/20 dark:border-amber-400/40 dark:bg-amber-500/[0.07]",
        preApproval && "border-border/70 bg-muted/20 shadow-none",
      )}
    >
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{t("title")}</h2>
          {posting.funded && posting.interview_slot !== null && (
            <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
              {fmt.number(posting.cv_approvals)} /{" "}
              {fmt.number(posting.interview_slot)}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <section className="space-y-3" aria-labelledby="capacity-slots-heading">
          <h3
            id="capacity-slots-heading"
            className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
          >
            {t("slots.title")}
          </h3>
          {posting.funded && posting.interview_slot !== null ? (
            <div className="space-y-2.5">
              <dl className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <CapacityFigure
                  label={t("slots.funded")}
                  value={posting.interview_slot}
                  icon={Coins}
                  tone="brand"
                />
                <CapacityFigure
                  label={t("slots.approved")}
                  value={posting.cv_approvals}
                  icon={BadgeCheck}
                  tone="violet"
                />
                <CapacityFigure
                  label={t("slots.openForApproval")}
                  value={posting.available_to_approve}
                  icon={Ticket}
                  tone={posting.available_to_approve > 0 ? "emerald" : "amber"}
                />
                <CapacityFigure
                  label={t("slots.started")}
                  value={posting.consumed}
                  icon={PlayCircle}
                  tone="sky"
                />
              </dl>
              <div
                aria-hidden
                className="h-2 w-full overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full rounded-full bg-rolecue-brand transition-all duration-300"
                  style={{ width: `${utilizationPct}%` }}
                />
              </div>
            </div>
          ) : (
            <p className="text-muted-foreground">
              {open ? t("slots.approvedUnfunded") : t("slots.notFunded")}
            </p>
          )}
        </section>

        <section
          className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-border/60 pt-3"
          aria-labelledby="capacity-cvs-heading"
        >
          <div className="flex flex-wrap items-baseline gap-2">
            <h3
              id="capacity-cvs-heading"
              className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
            >
              {t("cvs.title")}
              <span aria-hidden>:</span>
            </h3>
            <SubmittedCount
              takesApplications={takesApplications}
              query={submitted}
            />
          </div>
          {open && !posting.funded && (
            <p className="text-xs text-muted-foreground">
              {t("cvs.applyAfterFunding")}
            </p>
          )}
          <p className="min-w-0 flex-1 basis-64 text-xs leading-relaxed text-muted-foreground">
            {t("cvs.note")}
          </p>
        </section>

        {!posting.funded && open && (
          <section
            className="space-y-3 rounded-xl border border-amber-500/35 bg-background p-4 shadow-xs"
            aria-labelledby="capacity-fund-heading"
          >
            <h3
              id="capacity-fund-heading"
              className="text-sm font-semibold text-foreground"
            >
              {t("fund.title")}
            </h3>
            <p className="text-muted-foreground">{t("fund.note")}</p>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/40 px-3.5 py-2.5">
              <p className="font-medium text-foreground">
                {wallet.isSuccess
                  ? t("fund.walletBalance", {
                      amount: fmt.coins(wallet.data.balance),
                    })
                  : wallet.isPending
                    ? t("fund.walletLoading")
                    : t("fund.walletUnavailable")}
              </p>
              <Link
                href={routes.recruiter.billing}
                className="inline-flex min-h-11 items-center text-sm font-semibold text-rolecue-brand underline underline-offset-4 dark:text-sky-300"
              >
                {t("fund.viewWallet")}
              </Link>
            </div>
            <FundCapacityForm
              pricePerSlot={posting.price_per_slot}
              walletBalance={wallet.data?.balance}
              pending={fund.isPending}
              error={
                fund.isError
                  ? capacityErrorMessage(
                      fund.error,
                      errorsT,
                      t,
                      t("fund.failed"),
                    )
                  : null
              }
              onBuyCoins={
                user.role === "recruiter" || user.role === "candidate"
                  ? () => setAddingCoins(true)
                  : undefined
              }
              onSubmit={(slots) => {
                fund.reset();
                setPendingFundSlots(slots);
              }}
            />
          </section>
        )}
        {!posting.funded && !open && !closed && (
          <p className="text-muted-foreground">
            {posting.posting_status === "intake_closed"
              ? t("fund.intakeClosed")
              : t("fund.awaitingApproval")}
          </p>
        )}

        {open && (
          <section
            className="space-y-3"
            aria-labelledby="capacity-close-heading"
          >
            <h3 id="capacity-close-heading" className="font-semibold">
              {t("intake.title")}
            </h3>
            <p className="text-muted-foreground">{t("intake.description")}</p>
            <Button
              type="button"
              variant="outline"
              className="h-11 bg-background"
              onClick={() => {
                close.reset();
                setCloseOpen(true);
              }}
            >
              {t("intake.close")}
            </Button>
          </section>
        )}

        {closed && posting.interview_slot === null && (
          <Notice tone="locked" title={t("closedUnfunded.title")}>
            <p className="text-muted-foreground">
              {t("closedUnfunded.description")}
            </p>
          </Notice>
        )}

        {closed &&
          posting.interview_slot !== null &&
          posting.refunded !== null && (
            <Notice tone="locked" title={t("refunded.title")}>
              <p className="text-muted-foreground">
                {posting.refunded === 0
                  ? t("refunded.none")
                  : t("refunded.returned", {
                      amount: fmt.coins(posting.refunded),
                    })}
              </p>
            </Notice>
          )}

        <Dialog
          open={pendingFundSlots !== null}
          onOpenChange={(next) => {
            if (!next && !fund.isPending) setPendingFundSlots(null);
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("fundForm.confirmTitle")}</DialogTitle>
              <DialogDescription>
                {pendingFundSlots !== null
                  ? t("fundForm.confirmDescription", {
                      slots: pendingFundSlots,
                      amount: fmt.coins(
                        pendingFundSlots * posting.price_per_slot,
                      ),
                    })
                  : ""}
              </DialogDescription>
            </DialogHeader>
            {pendingFundSlots !== null && (
              <dl className="space-y-2 rounded-xl border border-border/80 bg-muted/35 p-4 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">
                    {t("fundForm.confirmSlots")}
                  </dt>
                  <dd className="font-semibold tabular-nums">
                    {fmt.number(pendingFundSlots)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">
                    {t("fundForm.confirmCost")}
                  </dt>
                  <dd className="font-semibold tabular-nums">
                    {fmt.coins(pendingFundSlots * posting.price_per_slot)}
                  </dd>
                </div>
                {wallet.data !== undefined && (
                  <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-2">
                    <dt className="text-muted-foreground">
                      {t("fundForm.confirmBalanceAfter")}
                    </dt>
                    <dd className="font-semibold tabular-nums">
                      {fmt.coins(
                        Math.max(
                          0,
                          wallet.data.balance -
                            pendingFundSlots * posting.price_per_slot,
                        ),
                      )}
                    </dd>
                  </div>
                )}
              </dl>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-11 cursor-pointer"
                disabled={fund.isPending}
                onClick={() => setPendingFundSlots(null)}
              >
                {tCommon("actions.cancel")}
              </Button>
              <Button
                type="button"
                className="h-11 cursor-pointer"
                disabled={fund.isPending || pendingFundSlots === null}
                aria-busy={fund.isPending}
                onClick={() => {
                  if (pendingFundSlots !== null) fund.mutate(pendingFundSlots);
                }}
              >
                {fund.isPending && (
                  <LoaderCircle
                    className="size-4 animate-spin motion-reduce:animate-none"
                    aria-hidden
                  />
                )}
                {fund.isPending
                  ? t("fundForm.funding")
                  : t("fundForm.confirmAction")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {(user.role === "recruiter" || user.role === "candidate") && (
          <AddCoinsDialog
            open={addingCoins}
            onOpenChange={setAddingCoins}
            userId={user.id}
            role={user.role}
          />
        )}

        <CloseIntakeDialog
          open={closeOpen}
          pending={close.isPending}
          capacity={posting}
          submittedTotal={submitted.data?.pagination.total}
          error={
            close.isError
              ? capacityErrorMessage(close.error, errorsT, t, t("closeFailed"))
              : null
          }
          onCancel={() => setCloseOpen(false)}
          onConfirm={() => close.mutate()}
        />
      </CardContent>
    </Card>
  );
}

// Each figure keeps its own hue so the four numbers are told apart at a glance.
const FIGURE_TONE = {
  brand: "bg-sky-500/15 text-sky-700 dark:text-sky-300", // gate-ignore: semantic metric hue (UI-RULES §1b)
  violet: "bg-violet-500/15 text-violet-700 dark:text-violet-300", // gate-ignore: semantic metric hue (UI-RULES §1b)
  emerald: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", // gate-ignore: semantic metric hue (UI-RULES §1b)
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300", // gate-ignore: semantic metric hue (UI-RULES §1b)
  sky: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300", // gate-ignore: semantic metric hue (UI-RULES §1b)
} as const;

function CapacityFigure({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
  tone: keyof typeof FIGURE_TONE;
}) {
  const fmt = useFormatters();
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border/80 bg-card px-3 py-2.5">
      <span
        aria-hidden
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-lg",
          FIGURE_TONE[tone],
        )}
      >
        <Icon className="size-4.5" />
      </span>
      <div className="min-w-0">
        <dt className="truncate text-xs font-medium text-muted-foreground">
          {label}
        </dt>
        <dd className="text-xl leading-tight font-bold tabular-nums text-foreground">
          {fmt.number(value)}
        </dd>
      </div>
    </div>
  );
}

function SubmittedCount({
  takesApplications,
  query,
}: {
  takesApplications: boolean;
  query: {
    isPending: boolean;
    isError: boolean;
    data?: { pagination: { total: number } };
  };
}) {
  const t = useTranslations("recruiter.capacity.submitted");
  const fmt = useFormatters();
  if (!takesApplications)
    return <p className="text-muted-foreground">{t("notOpen")}</p>;

  if (query.isPending)
    return (
      <>
        <Skeleton className="h-6 w-16 rounded-md" />
        <span className="sr-only">{t("loading")}</span>
      </>
    );
  if (query.isError || !query.data)
    return <p className="text-muted-foreground">{t("failed")}</p>;
  return (
    <p className="text-lg font-semibold tabular-nums">
      {fmt.number(query.data.pagination.total)}
    </p>
  );
}

function CapacityLoadError({
  error,
  retrying,
  onRetry,
}: {
  error: unknown;
  retrying: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations("recruiter.capacity.loadError");
  const tCommon = useTranslations("common");
  const { status, code } = apiError(error);
  const notFound =
    [400, 404].includes(status) || code === "JOB_POSTING_NOT_FOUND";
  const denied = isAccessDenied(error);
  return (
    <ErrorState
      variant="compact"
      title={denied ? t("denied") : notFound ? t("notFound") : t("failed")}
      description=""
      onRetry={!denied && !notFound ? onRetry : undefined}
      isRetrying={retrying}
      retryLabel={tCommon("actions.tryAgain")}
    />
  );
}
