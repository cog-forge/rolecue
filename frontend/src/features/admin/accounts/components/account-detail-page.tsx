"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Briefcase,
  Coins,
  History,
  LoaderCircle,
  LockKeyhole,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  UnlockKeyhole,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdminAccountUsageCard } from "@/features/analytics/components/admin-account-usage-card";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "@/components/account/user-avatar";
import { AccountLimitsPanel } from "./account-limits-panel";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  accountsKeys,
  adjustAccountCoins,
  getAccount,
  getAccountActionError,
  listAccountAuditLogs,
  updateAccountConfig,
  updateAccountLock,
  type AccountAction,
  type AccountList,
  type AdminAccount,
} from "../api/accounts";
import { AccountLockBadge, AccountRoleBadge } from "./account-badges";
import { AccountLockDialog } from "./account-lock-dialog";
import { accountDate, accountName } from "./accounts-table";
import { useAccountClock } from "../hooks/use-account-clock";
import { isAccountLocked } from "../schemas/account-state";

type DetailTab = "overview" | "coins" | "config" | "history" | "limits";

const COIN_PRESETS = [50, 100, 500, 1000] as const;
const QUOTA_PRESETS = [50, 100, 250, 500, 1000] as const;

const RECRUITER_PLANS = [
  {
    id: "starter",
    label: "Starter",
    desc: "100 Bank · 10 Postings · 100 AI/day",
    qBank: "100",
    postings: "10",
    slotPrice: "1",
    aiLimit: "100",
  },
  {
    id: "growth",
    label: "Growth",
    desc: "500 Bank · 50 Postings · 500 AI/day",
    qBank: "500",
    postings: "50",
    slotPrice: "1",
    aiLimit: "500",
  },
  {
    id: "enterprise",
    label: "Enterprise",
    desc: "5,000 Bank · 250 Postings · 2,500 AI/day",
    qBank: "5000",
    postings: "250",
    slotPrice: "1",
    aiLimit: "2500",
  },
] as const;

const CANDIDATE_PLANS = [
  {
    id: "scholarship",
    label: "Scholarship (Free)",
    desc: "0 coins/practice · 200 AI/day",
    practicePrice: "0",
    aiLimit: "200",
  },
  {
    id: "vip",
    label: "VIP Pro",
    desc: "0 coins/practice · 1,000 AI/day",
    practicePrice: "0",
    aiLimit: "1000",
  },
] as const;

const RECRUITER_FLAGS = [
  {
    key: "ai_question_categorize",
    label: "AI Question Categorization",
    desc: "Allow AI auto-categorization (Topic, Type, Bloom difficulty) when saving to Question Bank.",
  },
  {
    key: "ai_question_generate",
    label: "AI Question Generation",
    desc: "Allow generating interview questions with AI on job postings.",
  },
  {
    key: "bulk_bank_save",
    label: "Bulk Save to Question Bank",
    desc: "Allow saving job posting questions into private Question Bank.",
  },
] as const;

const CANDIDATE_FLAGS = [
  {
    key: "ai_practice_feedback",
    label: "AI Practice Evaluation",
    desc: "Allow detailed AI rubric scoring after practice interviews.",
  },
  {
    key: "roadmap_access",
    label: "Learning Roadmap",
    desc: "Allow personalized skill roadmap tracking.",
  },
] as const;

export function AccountDetailPage({
  id,
  initialTab = "overview",
}: {
  id: string;
  initialTab?: DetailTab;
}) {
  const fmt = useFormatters();
  const t = useTranslations("admin.accounts");
  const errorsT = useTranslations("errors");
  const viewer = useSessionUser();
  const cache = useQueryClient();

  const [lockOpen, setLockOpen] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);

  const detail = useQuery({
    queryKey: accountsKeys.detail(viewer.id, id),
    queryFn: ({ signal }) => getAccount(id, signal),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
  });

  const user = !detail.error ? detail.data : undefined;
  const now = useAccountClock(user ? [user] : [], detail.dataUpdatedAt);
  const locked = user ? isAccountLocked(user, now) : false;
  const expired = user?.banned && !locked && !!user.banExpires;

  const syncUpdatedAccount = (updated: AdminAccount) => {
    cache.setQueryData(accountsKeys.detail(viewer.id, id), updated);
    cache.setQueriesData<AccountList>(
      { queryKey: accountsKeys.lists(viewer.id) },
      (old) =>
        old && {
          ...old,
          users: old.users.map((row) =>
            row.id === updated.id ? updated : row,
          ),
        },
    );
    void cache.invalidateQueries({
      queryKey: accountsKeys.auditLogs(viewer.id, id),
    });
  };

  const lockMutation = useMutation({
    mutationFn: (action: AccountAction) => updateAccountLock(action),
    onSuccess: (res) => {
      syncUpdatedAccount(res.user);
      setLockOpen(false);
      setLockError(null);
      gooeyToast.success(
        res.user.banned
          ? "Account has been locked."
          : "Account has been unlocked.",
      );
    },
    onError: (err) => {
      setLockError(
        getAccountActionError(err, errorsT, "Could not update account lock."),
      );
    },
  });

  const canManageCoins =
    user != null &&
    (user.role === "candidate" || user.role === "recruiter") &&
    user.id !== viewer.id;
  const canManageConfig =
    user != null && (user.role === "recruiter" || user.role === "candidate");

  const resolvedDefaultTab: DetailTab =
    initialTab === "coins" && !canManageCoins
      ? "overview"
      : (initialTab === "config" ||
            initialTab === "history" ||
            initialTab === "limits") &&
          !canManageConfig
        ? "overview"
        : initialTab;

  return (
    <section className="mx-auto w-full min-w-0 max-w-6xl space-y-6">
      {/* Top Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="ghost" size="sm" className="-ml-2 gap-1.5">
          <Link href="/admin/users">
            <ArrowLeft className="size-4" aria-hidden />
            Back to users
          </Link>
        </Button>
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link href="/admin/business-settings">
            <SlidersHorizontal className="size-3.5" aria-hidden />
            System defaults
          </Link>
        </Button>
      </div>

      {detail.isPending && (
        <div className="space-y-4">
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      )}

      {detail.error && (
        <ErrorState
          description={t("details.loadFailed")}
          onRetry={() => void detail.refetch()}
          retryLabel={t("details.retry")}
          isRetrying={detail.isFetching}
        />
      )}

      {user && (
        <>
          {/* Full-Width User Profile & Quick KPIs Header */}
          <div className="rounded-xl border bg-card p-5 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-4">
                <UserAvatar
                  id={user.id}
                  name={accountName(user)}
                  image={user.image}
                />
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="truncate text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                      {accountName(user)}
                    </h1>
                    <AccountRoleBadge role={user.role} />
                    <AccountLockBadge user={user} checkedAt={now} />
                    {user.planTier && (
                      <Badge
                        variant="outline"
                        className="border-indigo-500/40 bg-indigo-500/10 text-xs capitalize text-indigo-700 dark:text-indigo-300"
                      >
                        <Sparkles className="mr-1 size-3" />
                        {user.planTier}
                      </Badge>
                    )}
                  </div>
                  <p className="truncate text-sm text-muted-foreground">
                    {user.email}
                  </p>
                </div>
              </div>

              {canManageConfig && (
                <Button
                  type="button"
                  variant={locked ? "outline" : "destructive"}
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    setLockError(null);
                    setLockOpen(true);
                  }}
                >
                  {locked ? (
                    <UnlockKeyhole className="size-4" aria-hidden />
                  ) : (
                    <LockKeyhole className="size-4" aria-hidden />
                  )}
                  {locked ? t("actions.unlock") : t("actions.lock")}
                </Button>
              )}
            </div>

            {user.role !== "admin" && (
              <div className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border bg-muted/25 px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    Wallet Balance
                  </p>
                  <p className="mt-1 flex items-center gap-1.5 text-lg font-bold text-foreground tabular-nums">
                    <Coins className="size-4 text-amber-500" />
                    {fmt.number(user.coinBalance)} coins
                  </p>
                </div>

                {user.role === "recruiter" ? (
                  <>
                    <div className="rounded-lg border bg-muted/25 px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-medium text-muted-foreground">
                          Question Bank
                        </p>
                        {user.questionBankCustomLimit !== null && (
                          <Badge
                            variant="outline"
                            className="h-4 border-indigo-500/40 bg-indigo-500/10 px-1.5 text-[10px] text-indigo-700 dark:text-indigo-300"
                          >
                            Custom
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 flex items-center gap-1.5 text-lg font-bold text-foreground tabular-nums">
                        <BookOpen className="size-4 text-rolecue-brand dark:text-sky-400" />
                        {user.questionBankActiveCount} /{" "}
                        {fmt.number(user.questionBankLimit)}
                      </p>
                    </div>
                    <div className="rounded-lg border bg-muted/25 px-3.5 py-2.5">
                      <p className="text-[11px] font-medium text-muted-foreground">
                        Active Job Postings
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 text-lg font-bold text-foreground tabular-nums">
                        <Briefcase className="size-4 text-muted-foreground" />
                        {user.activeJobPostingsCount} /{" "}
                        {fmt.number(user.maxActiveJobPostingsLimit)}
                      </p>
                    </div>
                    <div className="rounded-lg border bg-muted/25 px-3.5 py-2.5">
                      <p className="text-[11px] font-medium text-muted-foreground">
                        Slot Price · Daily AI
                      </p>
                      <p className="mt-1 text-lg font-bold text-foreground tabular-nums">
                        {fmt.number(user.interviewSlotPriceCoins)}c ·{" "}
                        {fmt.number(user.dailyAiActionsLimit)}/day
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rounded-lg border bg-muted/25 px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-medium text-muted-foreground">
                          Practice Interview Price
                        </p>
                        {user.practicePriceCustom !== null && (
                          <Badge
                            variant="outline"
                            className="h-4 border-indigo-500/40 bg-indigo-500/10 px-1.5 text-[10px] text-indigo-700 dark:text-indigo-300"
                          >
                            Custom
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 text-lg font-bold text-foreground tabular-nums">
                        {user.practicePriceCoins === 0
                          ? "Free (0 coins)"
                          : `${fmt.number(user.practicePriceCoins)} coins`}
                      </p>
                    </div>
                    <div className="rounded-lg border bg-muted/25 px-3.5 py-2.5">
                      <p className="text-[11px] font-medium text-muted-foreground">
                        Daily AI Actions Limit
                      </p>
                      <p className="mt-1 text-lg font-bold text-foreground tabular-nums">
                        {fmt.number(user.dailyAiActionsLimit)} / day
                      </p>
                    </div>
                    <div className="rounded-lg border bg-muted/25 px-3.5 py-2.5">
                      <p className="text-[11px] font-medium text-muted-foreground">
                        Configuration Mode
                      </p>
                      <p className="mt-1 text-sm font-semibold text-foreground">
                        {user.hasCustomConfig
                          ? "Custom overrides active"
                          : "Inheriting system defaults"}
                      </p>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Main Tabs */}
          <Tabs defaultValue={resolvedDefaultTab} className="space-y-5">
            <TabsList className="w-full justify-start">
              <TabsTrigger value="overview">Account</TabsTrigger>
              <TabsTrigger value="usage">Usage &amp; AI Cost</TabsTrigger>
              {canManageCoins && <TabsTrigger value="coins">Coins</TabsTrigger>}
              {canManageConfig && (
                <TabsTrigger value="config">Configuration</TabsTrigger>
              )}
              {canManageConfig && user.role === "recruiter" && (
                <TabsTrigger value="limits">Limits</TabsTrigger>
              )}
              {canManageConfig && (
                <TabsTrigger value="history" className="gap-1.5">
                  <History className="size-3.5" aria-hidden />
                  History
                </TabsTrigger>
              )}
            </TabsList>

            {/* Tab 1: Account Overview */}
            <TabsContent value="overview" className="space-y-4">
              <div className="rounded-xl border bg-card p-5">
                <h2 className="text-sm font-semibold text-foreground">
                  Account metadata
                </h2>
                <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {t("details.emailVerification")}
                    </dt>
                    <dd className="mt-0.5 font-medium">
                      {user.emailVerified
                        ? t("details.verified")
                        : t("details.notVerified")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {t("details.created")}
                    </dt>
                    <dd className="mt-0.5 font-medium">
                      {accountDate(user.createdAt, fmt)}
                    </dd>
                  </div>
                  {user.updatedAt && (
                    <div>
                      <dt className="text-xs text-muted-foreground">
                        {t("details.lastUpdated")}
                      </dt>
                      <dd className="mt-0.5 font-medium">
                        {accountDate(user.updatedAt, fmt)}
                      </dd>
                    </div>
                  )}
                  <div className="sm:col-span-2 lg:col-span-3">
                    <dt className="text-xs text-muted-foreground">
                      {t("details.accountId")}
                    </dt>
                    <dd className="mt-0.5 font-mono text-xs break-all">
                      {user.id}
                    </dd>
                  </div>
                </dl>
              </div>

              {(locked || expired) && (
                <div className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm">
                  <h3 className="font-semibold">
                    {expired
                      ? t("details.previousReason")
                      : t("details.recordedReason")}
                  </h3>
                  <p className="break-words text-muted-foreground">
                    {user.banReason || t("lockState.noReason")}
                  </p>
                  {user.banExpires && (
                    <p className="text-xs text-muted-foreground">
                      {locked
                        ? t("lockState.until", {
                            date: accountDate(user.banExpires, fmt),
                          })
                        : t("details.expired", {
                            date: accountDate(user.banExpires, fmt),
                          })}
                    </p>
                  )}
                </div>
              )}

              {user.role === "admin" && (
                <p className="text-xs text-muted-foreground">
                  {t("details.adminReadOnly")}
                </p>
              )}
            </TabsContent>

            <TabsContent value="usage">
              <AdminAccountUsageCard userId={user.id} />
            </TabsContent>

            {/* Tab 2: Coins */}
            {canManageCoins && (
              <TabsContent value="coins">
                <AccountCoinsPanel
                  key={`${user.id}:${user.coinBalance}`}
                  user={user}
                  errorsT={errorsT}
                  onUpdated={syncUpdatedAccount}
                />
              </TabsContent>
            )}

            {/* Tab 3: Configuration & Overrides */}
            {canManageConfig && (
              <TabsContent value="config">
                <AccountConfigPanel
                  key={`${user.id}:${user.planTier ?? "none"}:${user.questionBankCustomLimit ?? "d"}:${user.maxActiveJobPostingsCustom ?? "d"}:${user.interviewSlotPriceCustom ?? "d"}:${user.practicePriceCustom ?? "d"}:${user.dailyAiActionsCustom ?? "d"}:${JSON.stringify(user.featureFlags)}`}
                  user={user}
                  errorsT={errorsT}
                  onUpdated={syncUpdatedAccount}
                />
              </TabsContent>
            )}

            {canManageConfig && user.role === "recruiter" && (
              <TabsContent value="limits">
                <AccountLimitsPanel userId={user.id} />
              </TabsContent>
            )}

            {/* Tab 4: Audit History */}
            {canManageConfig && (
              <TabsContent value="history">
                <AccountAuditHistoryPanel
                  viewerId={viewer.id}
                  userId={user.id}
                />
              </TabsContent>
            )}
          </Tabs>

          {lockOpen && (
            <AccountLockDialog
              user={user}
              pending={lockMutation.isPending}
              blocked={lockMutation.isPending}
              error={lockError}
              onCancel={() => setLockOpen(false)}
              onRestoreFocus={() => {}}
              onConfirm={async (action) => {
                await lockMutation.mutateAsync(action);
              }}
            />
          )}
        </>
      )}
    </section>
  );
}

function AccountCoinsPanel({
  user,
  errorsT,
  onUpdated,
}: {
  user: AdminAccount;
  errorsT: ReturnType<typeof useTranslations<"errors">>;
  onUpdated: (updated: AdminAccount) => void;
}) {
  const fmt = useFormatters();
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [amountInput, setAmountInput] = useState("");
  const [reason, setReason] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    crypto.randomUUID(),
  );

  const parsedAmount = Number.parseInt(amountInput, 10);
  const validAmount =
    Number.isInteger(parsedAmount) &&
    parsedAmount >= 1 &&
    parsedAmount <= 1_000_000;
  const signedDelta = validAmount
    ? direction === "credit"
      ? parsedAmount
      : -parsedAmount
    : 0;
  const nextBalance = user.coinBalance + signedDelta;
  const exceedsBalance =
    direction === "debit" && validAmount && parsedAmount > user.coinBalance;
  const cleanReason = reason.trim();
  const validReason = cleanReason.length >= 3 && cleanReason.length <= 255;

  const mut = useMutation({
    mutationFn: () =>
      adjustAccountCoins(user.id, {
        delta: signedDelta,
        reason: cleanReason,
        idempotency_key: idempotencyKey,
      }),
    onSuccess: (res) => {
      onUpdated(res.user);
      setAmountInput("");
      setReason("");
      setIdempotencyKey(crypto.randomUUID());
      gooeyToast.success(
        `${res.delta > 0 ? "Credited" : "Debited"} ${fmt.number(Math.abs(res.delta))} coins. New balance: ${fmt.number(res.user.coinBalance)}.`,
      );
    },
    onError: (err) => {
      gooeyToast.error(
        getAccountActionError(err, errorsT, "Could not adjust coin balance."),
      );
    },
  });

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <form
        className="space-y-4 rounded-xl border bg-card p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!validAmount || exceedsBalance || !validReason || mut.isPending)
            return;
          mut.mutate();
        }}
      >
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Manual Coin Adjustment
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Recorded atomically in the wallet ledger and Admin Audit Log.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant={direction === "credit" ? "default" : "outline"}
            className={
              direction === "credit"
                ? "bg-emerald-600 text-white hover:bg-emerald-700"
                : ""
            }
            onClick={() => setDirection("credit")}
          >
            <Plus className="mr-1.5 size-4" />
            Credit (+)
          </Button>
          <Button
            type="button"
            variant={direction === "debit" ? "default" : "outline"}
            className={
              direction === "debit"
                ? "bg-rose-600 text-white hover:bg-rose-700"
                : ""
            }
            onClick={() => setDirection("debit")}
          >
            <Minus className="mr-1.5 size-4" />
            Debit (-)
          </Button>
        </div>

        <div className="space-y-2">
          <Label htmlFor="admin-coin-amount">Amount (coins)</Label>
          <Input
            id="admin-coin-amount"
            type="number"
            min={1}
            max={1000000}
            step={1}
            placeholder="e.g., 500"
            value={amountInput}
            disabled={mut.isPending}
            onChange={(e) => setAmountInput(e.target.value)}
          />
          <div className="flex flex-wrap gap-1.5">
            {COIN_PRESETS.map((preset) => (
              <Button
                key={preset}
                type="button"
                size="sm"
                variant="outline"
                className="h-7 rounded-full px-2.5 text-xs tabular-nums"
                disabled={mut.isPending}
                onClick={() => setAmountInput(String(preset))}
              >
                {direction === "credit" ? "+" : "-"}
                {fmt.number(preset)}
              </Button>
            ))}
          </div>
        </div>

        {exceedsBalance && (
          <p role="alert" className="text-xs font-medium text-destructive">
            Debit exceeds current balance ({fmt.number(user.coinBalance)}{" "}
            coins).
          </p>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="admin-coin-reason">
            Audit reason <span className="text-destructive">*</span>
          </Label>
          <Textarea
            id="admin-coin-reason"
            rows={3}
            maxLength={255}
            placeholder="Required for ledger audit (e.g., Enterprise pilot grant, refund for interrupted session)…"
            value={reason}
            disabled={mut.isPending}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        <Button
          type="submit"
          className="w-full sm:w-auto"
          disabled={
            !validAmount || exceedsBalance || !validReason || mut.isPending
          }
        >
          {mut.isPending && (
            <LoaderCircle className="mr-1.5 size-4 animate-spin" />
          )}
          {validAmount
            ? `${direction === "credit" ? "Credit" : "Debit"} ${fmt.number(parsedAmount)} coins`
            : "Apply coin adjustment"}
        </Button>
      </form>

      {/* Right Summary Preview */}
      <aside className="space-y-4 rounded-xl border bg-muted/30 p-5">
        <h3 className="text-sm font-semibold text-foreground">
          Balance preview
        </h3>
        <div className="space-y-3 text-sm tabular-nums">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Current balance</span>
            <span className="font-semibold">
              {fmt.number(user.coinBalance)} coins
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Adjustment</span>
            <span
              className={`font-semibold ${
                signedDelta > 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : signedDelta < 0
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-muted-foreground"
              }`}
            >
              {signedDelta > 0
                ? `+${fmt.number(signedDelta)}`
                : signedDelta < 0
                  ? `-${fmt.number(Math.abs(signedDelta))}`
                  : "0"}
            </span>
          </div>
          <div className="flex items-center justify-between border-t pt-3">
            <span className="font-medium text-foreground">New balance</span>
            <span
              className={`text-base font-bold ${
                exceedsBalance
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-foreground"
              }`}
            >
              {fmt.number(nextBalance)} coins
            </span>
          </div>
        </div>
        <p className="border-t pt-3 text-xs leading-relaxed text-muted-foreground">
          Admin adjustments are tagged separately as{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-[11px]">
            adjustment
          </code>{" "}
          in the wallet ledger so they never distort PayOS revenue or refund
          reports.
        </p>
      </aside>
    </div>
  );
}

function parseOptionalInt(
  raw: string,
  min: number,
  max: number,
): { valid: boolean; value: number | null } {
  const trimmed = raw.trim();
  if (trimmed === "") return { valid: true, value: null };
  if (!/^\d+$/.test(trimmed)) return { valid: false, value: null };
  const n = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(n) || n < min || n > max) {
    return { valid: false, value: null };
  }
  return { valid: true, value: n };
}

function AccountConfigPanel({
  user,
  errorsT,
  onUpdated,
}: {
  user: AdminAccount;
  errorsT: ReturnType<typeof useTranslations<"errors">>;
  onUpdated: (updated: AdminAccount) => void;
}) {
  const fmt = useFormatters();
  const isRecruiter = user.role === "recruiter";

  const [qBankInput, setQBankInput] = useState(
    user.questionBankCustomLimit !== null
      ? String(user.questionBankCustomLimit)
      : "",
  );
  const [maxPostingsInput, setMaxPostingsInput] = useState(
    user.maxActiveJobPostingsCustom !== null
      ? String(user.maxActiveJobPostingsCustom)
      : "",
  );
  const [slotPriceInput, setSlotPriceInput] = useState(
    user.interviewSlotPriceCustom !== null
      ? String(user.interviewSlotPriceCustom)
      : "",
  );
  const [practicePriceInput, setPracticePriceInput] = useState(
    user.practicePriceCustom !== null ? String(user.practicePriceCustom) : "",
  );
  const [aiLimitInput, setAiLimitInput] = useState(
    user.dailyAiActionsCustom !== null ? String(user.dailyAiActionsCustom) : "",
  );
  const [planTier, setPlanTier] = useState<string | null>(user.planTier);
  const [featureFlags, setFeatureFlags] = useState<Record<string, boolean>>(
    () => ({ ...user.featureFlags }),
  );
  const [reason, setReason] = useState("");
  const [confirmOverQuota, setConfirmOverQuota] = useState(false);

  const qBank = parseOptionalInt(qBankInput, 1, 50000);
  const maxPostings = parseOptionalInt(maxPostingsInput, 1, 1000);
  const slotPrice = parseOptionalInt(slotPriceInput, 1, 1000);
  const practicePrice = parseOptionalInt(practicePriceInput, 0, 1000);
  const aiLimit = parseOptionalInt(aiLimitInput, 1, 10000);

  const effectiveNextQBank = qBank.value ?? user.questionBankDefaultLimit;
  const isBelowActiveQBank =
    isRecruiter &&
    qBank.valid &&
    effectiveNextQBank < user.questionBankActiveCount;

  const allValid = isRecruiter
    ? qBank.valid && maxPostings.valid && slotPrice.valid && aiLimit.valid
    : practicePrice.valid && aiLimit.valid;

  const flagsChanged =
    JSON.stringify(featureFlags) !== JSON.stringify(user.featureFlags ?? {});

  const dirty =
    planTier !== user.planTier ||
    flagsChanged ||
    (isRecruiter
      ? qBank.value !== user.questionBankCustomLimit ||
        maxPostings.value !== user.maxActiveJobPostingsCustom ||
        slotPrice.value !== user.interviewSlotPriceCustom ||
        aiLimit.value !== user.dailyAiActionsCustom
      : practicePrice.value !== user.practicePriceCustom ||
        aiLimit.value !== user.dailyAiActionsCustom);

  const qBankPct = Math.min(
    100,
    Math.round(
      (user.questionBankActiveCount / Math.max(1, user.questionBankLimit)) *
        100,
    ),
  );

  const mut = useMutation({
    mutationFn: (payload: {
      question_bank_limit: number | null;
      max_active_job_postings: number | null;
      interview_slot_price_coins: number | null;
      practice_price_coins: number | null;
      daily_ai_actions_limit: number | null;
      plan_tier: string | null;
      feature_flags: Record<string, boolean>;
      reason: string;
    }) => updateAccountConfig(user.id, payload),
    onSuccess: (updated) => {
      onUpdated(updated);
      setReason("");
      setConfirmOverQuota(false);
      gooeyToast.success(
        updated.hasCustomConfig
          ? "Saved per-user configuration overrides."
          : "Reset all settings to inherit system defaults.",
      );
    },
    onError: (err) => {
      gooeyToast.error(
        getAccountActionError(
          err,
          errorsT,
          "Could not update user configuration.",
        ),
      );
    },
  });

  const handleResetAll = () => {
    mut.mutate({
      question_bank_limit: null,
      max_active_job_postings: null,
      interview_slot_price_coins: null,
      practice_price_coins: null,
      daily_ai_actions_limit: null,
      plan_tier: null,
      feature_flags: {},
      reason: "Reset all per-user overrides to system defaults",
    });
  };

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (
          !allValid ||
          !dirty ||
          (isBelowActiveQBank && !confirmOverQuota) ||
          mut.isPending
        ) {
          return;
        }
        mut.mutate({
          question_bank_limit: isRecruiter ? qBank.value : null,
          max_active_job_postings: isRecruiter ? maxPostings.value : null,
          interview_slot_price_coins: isRecruiter ? slotPrice.value : null,
          practice_price_coins: !isRecruiter ? practicePrice.value : null,
          daily_ai_actions_limit: aiLimit.value,
          plan_tier: planTier,
          feature_flags: featureFlags,
          reason: reason.trim() || "Admin per-user configuration override",
        });
      }}
    >
      {/* Sticky Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-3">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Leave any field blank to inherit the live{" "}
          <span className="font-semibold text-foreground">System default</span>{" "}
          from Business Settings. Custom values override system defaults for
          this user only.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {user.hasCustomConfig && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={mut.isPending}
              onClick={handleResetAll}
            >
              <RotateCcw className="mr-1.5 size-3.5" />
              Reset all defaults
            </Button>
          )}
          <Button
            type="submit"
            size="sm"
            disabled={
              !allValid ||
              !dirty ||
              (isBelowActiveQBank && !confirmOverQuota) ||
              mut.isPending
            }
          >
            {mut.isPending && (
              <LoaderCircle className="mr-1.5 size-4 animate-spin" />
            )}
            Save configuration
          </Button>
        </div>
      </div>

      {/* 2-Column SaaS Configuration Layout */}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        {/* Left Column: Quotas & Price Overrides */}
        <div className="space-y-4">
          {isRecruiter && (
            <>
              <div className="space-y-3 rounded-xl border bg-card p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Label
                      htmlFor="admin-qbank-limit"
                      className="text-sm font-semibold"
                    >
                      Question Bank capacity
                    </Label>
                    <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                      Using{" "}
                      <strong className="text-foreground">
                        {user.questionBankActiveCount}
                      </strong>{" "}
                      / {fmt.number(user.questionBankLimit)} active questions
                    </p>
                  </div>
                  <OverrideBadge
                    isCustom={qBank.value !== null}
                    defaultLabel={`System default (${fmt.number(user.questionBankDefaultLimit)})`}
                  />
                </div>

                <Progress value={qBankPct} aria-label="Question Bank usage" />

                <div className="flex items-center gap-2">
                  <Input
                    id="admin-qbank-limit"
                    inputMode="numeric"
                    placeholder={`System default (${fmt.number(user.questionBankDefaultLimit)})`}
                    value={qBankInput}
                    disabled={mut.isPending}
                    onChange={(e) => {
                      setQBankInput(e.target.value);
                      setConfirmOverQuota(false);
                    }}
                  />
                  {qBankInput.trim() !== "" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="shrink-0 text-xs"
                      disabled={mut.isPending}
                      onClick={() => {
                        setQBankInput("");
                        setConfirmOverQuota(false);
                      }}
                    >
                      <RotateCcw className="mr-1 size-3" />
                      Default
                    </Button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {QUOTA_PRESETS.map((preset) => (
                    <Button
                      key={preset}
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 rounded-full px-2.5 text-xs tabular-nums"
                      disabled={mut.isPending}
                      onClick={() => {
                        setQBankInput(String(preset));
                        setConfirmOverQuota(false);
                      }}
                    >
                      {fmt.number(preset)}
                    </Button>
                  ))}
                </div>

                {!qBank.valid && (
                  <p className="text-xs text-destructive">
                    Enter a whole number from 1 to 50,000, or leave blank for
                    system default.
                  </p>
                )}

                {isBelowActiveQBank && (
                  <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                      <p className="leading-relaxed">
                        Effective limit (
                        <strong>{fmt.number(effectiveNextQBank)}</strong>) is
                        below this recruiter&apos;s current{" "}
                        <strong>{user.questionBankActiveCount}</strong> active
                        questions. Existing questions will NOT be deleted, but
                        adding, bulk-saving, or restoring will be blocked until
                        they free at least{" "}
                        <strong>
                          {user.questionBankActiveCount - effectiveNextQBank}
                        </strong>{" "}
                        slots.
                      </p>
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 font-medium">
                      <Checkbox
                        checked={confirmOverQuota}
                        onCheckedChange={(v) => setConfirmOverQuota(Boolean(v))}
                      />
                      I understand this recruiter will be over quota
                    </label>
                  </div>
                )}
              </div>

              <OverrideFieldCard
                id="admin-max-postings"
                label="Max active job postings"
                hint={`Currently managing ${user.activeJobPostingsCount} non-closed posting(s). Allowed: 1–1,000.`}
                value={maxPostingsInput}
                defaultValue={user.maxActiveJobPostingsDefault}
                unit="postings"
                valid={maxPostings.valid}
                errorText="Enter a whole number from 1 to 1,000, or leave blank."
                disabled={mut.isPending}
                onChange={setMaxPostingsInput}
              />

              <OverrideFieldCard
                id="admin-slot-price"
                label="Recruitment interview slot price"
                hint="Custom coin price per interview slot funded by this recruiter. Allowed: 1–1,000."
                value={slotPriceInput}
                defaultValue={user.interviewSlotPriceDefault}
                unit="coins"
                valid={slotPrice.valid}
                errorText="Enter a whole number from 1 to 1,000, or leave blank."
                disabled={mut.isPending}
                onChange={setSlotPriceInput}
              />
            </>
          )}

          {!isRecruiter && (
            <OverrideFieldCard
              id="admin-practice-price"
              label="Practice interview price"
              hint="Custom coin price per practice session (0 = free scholarship/VIP tier). Allowed: 0–1,000."
              value={practicePriceInput}
              defaultValue={user.practicePriceDefault}
              unit="coins"
              valid={practicePrice.valid}
              errorText="Enter a whole number from 0 to 1,000, or leave blank."
              disabled={mut.isPending}
              onChange={setPracticePriceInput}
            />
          )}

          <OverrideFieldCard
            id="admin-daily-ai-limit"
            label="Daily AI actions limit"
            hint="Custom daily AI generation & classification quota for this account. Allowed: 1–10,000."
            value={aiLimitInput}
            defaultValue={user.dailyAiActionsDefault}
            unit="actions/day"
            valid={aiLimit.valid}
            errorText="Enter a whole number from 1 to 10,000, or leave blank."
            disabled={mut.isPending}
            onChange={setAiLimitInput}
          />
        </div>

        {/* Right Column: Plan Presets, Feature Flags, Audit Note */}
        <div className="space-y-4">
          <div className="space-y-3 rounded-xl border bg-card p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-semibold">
                <Sparkles className="size-4 text-indigo-500" aria-hidden />
                Quick Plan Presets
              </div>
              {planTier && (
                <Badge
                  variant="outline"
                  className="border-indigo-500/40 bg-indigo-500/10 text-[11px] capitalize text-indigo-700 dark:text-indigo-300"
                >
                  {planTier}
                </Badge>
              )}
            </div>
            <div className="grid gap-2">
              {isRecruiter
                ? RECRUITER_PLANS.map((plan) => (
                    <button
                      key={plan.id}
                      type="button"
                      disabled={mut.isPending}
                      onClick={() => {
                        setPlanTier(plan.id);
                        setQBankInput(plan.qBank);
                        setMaxPostingsInput(plan.postings);
                        setSlotPriceInput(plan.slotPrice);
                        setAiLimitInput(plan.aiLimit);
                        setConfirmOverQuota(false);
                      }}
                      className={`cursor-pointer rounded-lg border p-3 text-left transition-colors hover:bg-muted/60 ${
                        planTier === plan.id
                          ? "border-indigo-500 bg-indigo-500/5"
                          : "bg-background"
                      }`}
                    >
                      <p className="text-xs font-semibold text-foreground">
                        {plan.label}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {plan.desc}
                      </p>
                    </button>
                  ))
                : CANDIDATE_PLANS.map((plan) => (
                    <button
                      key={plan.id}
                      type="button"
                      disabled={mut.isPending}
                      onClick={() => {
                        setPlanTier(plan.id);
                        setPracticePriceInput(plan.practicePrice);
                        setAiLimitInput(plan.aiLimit);
                      }}
                      className={`cursor-pointer rounded-lg border p-3 text-left transition-colors hover:bg-muted/60 ${
                        planTier === plan.id
                          ? "border-indigo-500 bg-indigo-500/5"
                          : "bg-background"
                      }`}
                    >
                      <p className="text-xs font-semibold text-foreground">
                        {plan.label}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {plan.desc}
                      </p>
                    </button>
                  ))}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border bg-card p-5">
            <div>
              <p className="text-sm font-semibold text-foreground">
                Feature flags
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Toggle individual product capabilities for this account (enabled
                by default).
              </p>
            </div>
            <div className="space-y-2.5">
              {(isRecruiter ? RECRUITER_FLAGS : CANDIDATE_FLAGS).map((flag) => {
                const enabled = featureFlags[flag.key] !== false;
                return (
                  <label
                    key={flag.key}
                    className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border bg-muted/20 p-3 transition-colors hover:bg-muted/40"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground">
                        {flag.label}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                        {flag.desc}
                      </p>
                    </div>
                    <Checkbox
                      checked={enabled}
                      disabled={mut.isPending}
                      onCheckedChange={(checked) => {
                        const nextVal = Boolean(checked);
                        setFeatureFlags((prev) => {
                          const next = { ...prev };
                          if (nextVal) {
                            delete next[flag.key];
                          } else {
                            next[flag.key] = false;
                          }
                          return next;
                        });
                      }}
                    />
                  </label>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl border bg-card p-5">
            <Label
              htmlFor="admin-config-reason"
              className="text-xs font-semibold"
            >
              Audit note (optional)
            </Label>
            <Input
              id="admin-config-reason"
              maxLength={255}
              placeholder="e.g., Enterprise plan upgrade, Pilot partner discount…"
              value={reason}
              disabled={mut.isPending}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        </div>
      </div>
    </form>
  );
}

function OverrideBadge({
  isCustom,
  defaultLabel,
}: {
  isCustom: boolean;
  defaultLabel: string;
}) {
  return isCustom ? (
    <Badge
      variant="outline"
      className="shrink-0 border-indigo-500/40 bg-indigo-500/10 text-[11px] font-medium text-indigo-700 dark:text-indigo-300"
    >
      Custom override
    </Badge>
  ) : (
    <Badge variant="outline" className="shrink-0 text-[11px] font-normal">
      {defaultLabel}
    </Badge>
  );
}

function OverrideFieldCard({
  id,
  label,
  hint,
  value,
  defaultValue,
  unit,
  valid,
  errorText,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: string;
  defaultValue: number;
  unit: string;
  valid: boolean;
  errorText: string;
  disabled: boolean;
  onChange: (next: string) => void;
}) {
  const fmt = useFormatters();
  const isCustom = value.trim() !== "";
  return (
    <div className="space-y-2.5 rounded-xl border bg-card p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Label htmlFor={id} className="text-sm font-semibold">
            {label}
          </Label>
          <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
        </div>
        <OverrideBadge
          isCustom={isCustom}
          defaultLabel={`Default: ${fmt.number(defaultValue)} ${unit}`}
        />
      </div>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          inputMode="numeric"
          placeholder={`System default (${fmt.number(defaultValue)} ${unit})`}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
        {isCustom && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="shrink-0 text-xs"
            disabled={disabled}
            onClick={() => onChange("")}
          >
            <RotateCcw className="mr-1 size-3" />
            Default
          </Button>
        )}
      </div>
      {!valid && <p className="text-xs text-destructive">{errorText}</p>}
    </div>
  );
}

function AccountAuditHistoryPanel({
  viewerId,
  userId,
}: {
  viewerId: string;
  userId: string;
}) {
  const fmt = useFormatters();
  const query = useQuery({
    queryKey: accountsKeys.auditLogs(viewerId, userId),
    queryFn: ({ signal }) => listAccountAuditLogs(userId, signal),
    staleTime: 0,
  });

  if (query.isPending) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        Loading audit history…
      </p>
    );
  }
  if (query.isError) {
    return (
      <ErrorState
        description="Could not load audit history."
        onRetry={() => void query.refetch()}
        retryLabel="Retry"
        isRetrying={query.isFetching}
      />
    );
  }
  const logs = query.data ?? [];
  if (logs.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        No admin coin adjustments or configuration overrides recorded yet.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {logs.map((entry) => {
        const isWallet = entry.action === "wallet_adjust";
        const delta = entry.delta_amount ?? 0;
        const after = entry.after_state ?? {};
        const before = entry.before_state ?? {};
        const changedFields = !isWallet
          ? Object.keys(after).filter(
              (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]),
            )
          : [];

        return (
          <div
            key={entry.id}
            className="space-y-1.5 rounded-xl border bg-card p-4 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {isWallet ? (
                  <Badge
                    variant="outline"
                    className={
                      delta >= 0
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                    }
                  >
                    {delta >= 0
                      ? `+${fmt.number(delta)} coins`
                      : `-${fmt.number(Math.abs(delta))} coins`}
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                  >
                    Config update
                  </Badge>
                )}
                <span className="font-medium text-foreground">
                  by {entry.actor_admin_name}
                </span>
              </div>
              <time
                dateTime={entry.created_at.toISOString()}
                className="text-[11px] text-muted-foreground tabular-nums"
              >
                {accountDate(entry.created_at, fmt)}
              </time>
            </div>
            {entry.reason && (
              <p className="text-muted-foreground">{entry.reason}</p>
            )}
            {changedFields.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {changedFields.map((key) => (
                  <span
                    key={key}
                    className="rounded border bg-muted/40 px-2 py-0.5 font-mono text-[11px] text-foreground"
                  >
                    {key}: {formatAuditValue(before[key])} →{" "}
                    {formatAuditValue(after[key])}
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function formatAuditValue(v: unknown): string {
  if (v === null || v === undefined) return "default";
  if (typeof v === "object") {
    const entries = Object.entries(v as Record<string, unknown>);
    if (entries.length === 0) return "{}";
    return entries.map(([k, val]) => `${k}=${String(val)}`).join(", ");
  }
  return String(v);
}
