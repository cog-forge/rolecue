"use client";

import { ErrorState } from "@/components/ui/error-state";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import {
  AlertTriangle,
  BookOpen,
  Coins,
  History,
  LoaderCircle,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "@/components/account/user-avatar";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  accountsKeys,
  adjustAccountCoins,
  getAccount,
  getAccountActionError,
  isAdminAccessError,
  listAccountAuditLogs,
  updateAccountConfig,
  type AccountList,
  type AdminAccount,
} from "../api/accounts";
import { AccountRoleBadge, AccountLockBadge } from "./account-badges";
import { accountDate, accountName } from "./accounts-table";
import { isAccountLocked } from "../schemas/account-state";
import { useAccountClock } from "../hooks/use-account-clock";
import { useFormatters } from "@/lib/i18n/use-formatters";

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

export function AccountDetailsSheet({
  id,
  initialTab = "overview",
  onClose,
  onRestoreFocus,
  onAccessError,
}: {
  id: string;
  initialTab?: "overview" | "coins" | "config";
  onClose: () => void;
  onRestoreFocus: () => void;
  onAccessError: () => Promise<void>;
}) {
  const fmt = useFormatters();
  const t = useTranslations("admin.accounts");
  const errorsT = useTranslations("errors");
  const viewer = useSessionUser();
  const cache = useQueryClient();

  const detail = useQuery({
    queryKey: accountsKeys.detail(viewer.id, id),
    queryFn: ({ signal }) => getAccount(id, signal),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
  });
  const denied = isAdminAccessError(detail.error);
  useEffect(() => {
    if (denied) void onAccessError();
  }, [denied, onAccessError]);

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

  const canManageCoins =
    user != null &&
    (user.role === "candidate" || user.role === "recruiter") &&
    user.id !== viewer.id;
  const canManageConfig =
    user != null && (user.role === "recruiter" || user.role === "candidate");

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <SheetHeader className="shrink-0 border-b px-6 py-4">
          <SheetTitle>{t("details.title")}</SheetTitle>
          <SheetDescription>{t("details.description")}</SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {detail.isPending && (
            <p role="status" className="text-sm text-muted-foreground">
              {t("details.loading")}
            </p>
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
            <div className="space-y-5">
              {/* Sticky-style User Summary Header */}
              <div className="space-y-3 rounded-xl border bg-muted/25 p-4">
                <div className="flex items-center gap-3">
                  <UserAvatar
                    id={user.id}
                    name={accountName(user)}
                    image={user.image}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-base font-bold text-foreground">
                        {accountName(user)}
                      </h2>
                      <AccountRoleBadge role={user.role} />
                      <AccountLockBadge user={user} checkedAt={now} />
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {user.email}
                    </p>
                  </div>
                </div>

                {user.role !== "admin" && (
                  <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 font-semibold text-foreground tabular-nums">
                      <Coins className="size-3.5 text-amber-500" />
                      {fmt.number(user.coinBalance)} coins
                    </span>
                    {user.role === "recruiter" && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 font-semibold text-foreground tabular-nums">
                        <BookOpen className="size-3.5 text-rolecue-brand dark:text-sky-400" />
                        Bank: {user.questionBankActiveCount} /{" "}
                        {user.questionBankLimit}
                        {user.questionBankCustomLimit !== null && (
                          <Badge
                            variant="secondary"
                            className="h-4 px-1.5 text-[10px]"
                          >
                            Custom
                          </Badge>
                        )}
                      </span>
                    )}
                    {user.hasCustomConfig && (
                      <Badge
                        variant="outline"
                        className="border-indigo-500/40 bg-indigo-500/10 text-[11px] font-medium text-indigo-700 dark:text-indigo-300"
                      >
                        <SlidersHorizontal className="mr-1 size-3" />
                        Custom overrides active
                      </Badge>
                    )}
                  </div>
                )}
              </div>

              <Tabs
                defaultValue={
                  initialTab === "coins" && !canManageCoins
                    ? "overview"
                    : initialTab === "config" && !canManageConfig
                      ? "overview"
                      : initialTab
                }
                className="space-y-4"
              >
                <TabsList className="w-full justify-start">
                  <TabsTrigger value="overview">Account</TabsTrigger>
                  {canManageCoins && (
                    <TabsTrigger value="coins">Coins</TabsTrigger>
                  )}
                  {canManageConfig && (
                    <TabsTrigger value="config">Configuration</TabsTrigger>
                  )}
                  {canManageConfig && (
                    <TabsTrigger value="history" className="gap-1">
                      <History className="size-3.5" aria-hidden />
                      History
                    </TabsTrigger>
                  )}
                </TabsList>

                <TabsContent value="overview" className="space-y-4">
                  <dl className="divide-y rounded-xl border bg-card px-4 text-sm">
                    {[
                      [t("details.accountId"), user.id],
                      [
                        t("details.emailVerification"),
                        user.emailVerified
                          ? t("details.verified")
                          : t("details.notVerified"),
                      ],
                      [t("details.created"), accountDate(user.createdAt, fmt)],
                      [
                        t("details.lastUpdated"),
                        user.updatedAt
                          ? accountDate(user.updatedAt, fmt)
                          : t("details.notAvailable"),
                      ],
                      [
                        t("details.lockDuration"),
                        locked
                          ? user.banExpires
                            ? t("lockState.until", {
                                date: accountDate(user.banExpires, fmt),
                              })
                            : t("lockState.indefinitely")
                          : t("details.noCurrentLock"),
                      ],
                    ].map(([label, value]) => (
                      <div key={label} className="space-y-0.5 py-3">
                        <dt className="text-xs text-muted-foreground">
                          {label}
                        </dt>
                        <dd className="break-words font-medium text-foreground">
                          {value}
                        </dd>
                      </div>
                    ))}
                  </dl>

                  {expired && user.banExpires && (
                    <p className="text-xs text-muted-foreground">
                      {t("details.expired", {
                        date: accountDate(user.banExpires, fmt),
                      })}
                    </p>
                  )}
                  {user.banned && (
                    <div className="space-y-1.5 rounded-lg border border-rose-500/30 bg-rose-500/[0.05] p-3.5 text-xs">
                      <h3 className="font-semibold text-foreground">
                        {expired
                          ? t("details.previousReason")
                          : t("details.recordedReason")}
                      </h3>
                      <p className="break-words text-muted-foreground">
                        {user.banReason || t("lockState.noReason")}
                      </p>
                    </div>
                  )}
                  {user.role === "admin" && (
                    <p className="text-xs text-muted-foreground">
                      {t("details.adminReadOnly")}
                    </p>
                  )}
                </TabsContent>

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

                {canManageConfig && (
                  <TabsContent value="history">
                    <AccountAuditHistoryPanel
                      viewerId={viewer.id}
                      userId={user.id}
                    />
                  </TabsContent>
                )}
              </Tabs>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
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
    <form
      className="space-y-4 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!validAmount || exceedsBalance || !validReason || mut.isPending)
          return;
        mut.mutate();
      }}
    >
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

      <div className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/30 p-3 text-center text-xs tabular-nums">
        <div>
          <p className="text-muted-foreground">Current</p>
          <p className="mt-0.5 text-sm font-semibold text-foreground">
            {fmt.number(user.coinBalance)}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Adjustment</p>
          <p
            className={`mt-0.5 text-sm font-semibold ${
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
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">New balance</p>
          <p
            className={`mt-0.5 text-sm font-bold ${
              exceedsBalance
                ? "text-rose-600 dark:text-rose-400"
                : "text-foreground"
            }`}
          >
            {fmt.number(nextBalance)}
          </p>
        </div>
      </div>

      {exceedsBalance && (
        <p role="alert" className="text-xs font-medium text-destructive">
          Debit exceeds current balance ({fmt.number(user.coinBalance)} coins).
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
        className="w-full"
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
      className="space-y-4"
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
      <div className="rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
        Leave a field blank to inherit the live{" "}
        <span className="font-semibold text-foreground">System default</span>{" "}
        from Business Settings. Any custom value overrides the system default
        for this account only.
      </div>

      {/* 1-Click SaaS Plan Presets */}
      <div className="space-y-2.5 rounded-xl border bg-card p-4">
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
        <div className="grid gap-2 sm:grid-cols-2">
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
                  className={`cursor-pointer rounded-lg border p-2.5 text-left transition-colors hover:bg-muted/60 ${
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
                  className={`cursor-pointer rounded-lg border p-2.5 text-left transition-colors hover:bg-muted/60 ${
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

      {isRecruiter && (
        <>
          {/* 1. Question Bank Capacity */}
          <div className="space-y-3 rounded-xl border bg-card p-4">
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
                Enter a whole number from 1 to 50,000, or leave blank for system
                default.
              </p>
            )}

            {isBelowActiveQBank && (
              <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <p className="leading-relaxed">
                    Effective limit (
                    <strong>{fmt.number(effectiveNextQBank)}</strong>) is below
                    this recruiter&apos;s current{" "}
                    <strong>{user.questionBankActiveCount}</strong> active
                    questions. Existing questions will NOT be deleted, but
                    adding, bulk-saving, or restoring will be blocked until they
                    free at least{" "}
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

          {/* 2. Max Active Job Postings */}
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

          {/* 3. Recruitment Interview Slot Price */}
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
        /* Candidate: Practice Interview Price */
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

      {/* Daily AI Actions Limit (Recruiter & Candidate) */}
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

      {/* Per-User Feature Flags */}
      <div className="space-y-3 rounded-xl border bg-card p-4">
        <div>
          <p className="text-sm font-semibold text-foreground">Feature flags</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Toggle individual product capabilities for this account (enabled by
            default).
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

      <div className="space-y-1.5 rounded-xl border bg-card p-4">
        <Label htmlFor="admin-config-reason" className="text-xs font-semibold">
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

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          className="flex-1"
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
        {user.hasCustomConfig && (
          <Button
            type="button"
            variant="outline"
            disabled={mut.isPending}
            onClick={handleResetAll}
          >
            <RotateCcw className="mr-1.5 size-3.5" />
            Reset all defaults
          </Button>
        )}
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
    <div className="space-y-2.5 rounded-xl border bg-card p-4">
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
      <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        No admin coin adjustments or configuration overrides recorded yet.
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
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
            className="space-y-1.5 rounded-xl border bg-card p-3.5 text-xs"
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
