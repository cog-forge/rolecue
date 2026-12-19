"use client";

import { useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import {
  AlertTriangle,
  History,
  KeyRound,
  LoaderCircle,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Unlock,
  BookOpen as QBankIcon,
  Coins as CoinIcon,
  Bot as BotIcon,
  Rocket,
  Sprout,
  Building2,
  GraduationCap as ScholarIcon,
  Crown,
  Power,
  Info,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  accountsKeys,
  adjustAccountCoins,
  getAccountActionError,
  listAccountAuditLogs,
  updateAccountConfig,
  type AdminAccount,
} from "../api/accounts";
import { accountDate, accountName } from "./accounts-table";

const COIN_PRESETS = [50, 100, 500, 1000] as const;
const QUOTA_PRESETS = [50, 100, 250, 500, 1000] as const;

const RECRUITER_PLANS = [
  {
    id: "starter",
    qBank: "100",
    postings: "10",
    slotPrice: "1",
    aiLimit: "100",
  },
  {
    id: "growth",
    qBank: "500",
    postings: "50",
    slotPrice: "1",
    aiLimit: "500",
  },
  {
    id: "enterprise",
    qBank: "5000",
    postings: "250",
    slotPrice: "1",
    aiLimit: "2500",
  },
] as const;

const CANDIDATE_PLANS = [
  { id: "scholarship", practicePrice: "0", aiLimit: "200" },
  { id: "vip", practicePrice: "0", aiLimit: "1000" },
] as const;

// One hue and icon per plan, so a preset is recognised without reading it.
const PLAN_STYLE = {
  starter: {
    icon: Sprout,
    chip: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
    selected: "border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40",
  }, // gate-ignore: semantic plan hue (UI-RULES §1b)
  growth: {
    icon: Rocket,
    chip: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    selected: "border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/40",
  }, // gate-ignore: semantic plan hue (UI-RULES §1b)
  enterprise: {
    icon: Building2,
    chip: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
    selected: "border-violet-500 bg-violet-500/10 ring-1 ring-violet-500/40",
  }, // gate-ignore: semantic plan hue (UI-RULES §1b)
  scholarship: {
    icon: ScholarIcon,
    chip: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
    selected: "border-amber-500 bg-amber-500/10 ring-1 ring-amber-500/40",
  }, // gate-ignore: semantic plan hue (UI-RULES §1b)
  vip: {
    icon: Crown,
    chip: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
    selected: "border-rose-500 bg-rose-500/10 ring-1 ring-rose-500/40",
  }, // gate-ignore: semantic plan hue (UI-RULES §1b)
} as const;

const RECRUITER_FLAG_KEYS = [
  "ai_question_categorize",
  "ai_question_generate",
  "bulk_bank_save",
] as const;

const CANDIDATE_FLAG_KEYS = ["ai_practice_feedback", "roadmap_access"] as const;

export function AccountCoinsPanel({
  user,
  errorsT,
  onUpdated,
  compact = false,
}: {
  user: AdminAccount;
  errorsT: ReturnType<typeof useTranslations<"errors">>;
  onUpdated: (updated: AdminAccount) => void;
  compact?: boolean;
}) {
  const t = useTranslations("admin.accounts.details.coinsPanel");
  const tCommon = useTranslations("common");
  const tKpi = useTranslations("admin.accounts.details.kpi");
  const fmt = useFormatters();
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [amountInput, setAmountInput] = useState("");
  const [reason, setReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // One key per (user, signedDelta) intent: retrying an ambiguous 5xx/network failure reuses the key
  // so the server applies it once, while changing direction/amount or hitting a confirmed 4xx rotates it.
  const attemptRef = useRef<{
    userId: string;
    delta: number;
    key: string;
  } | null>(null);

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
    mutationFn: () => {
      if (
        attemptRef.current?.userId !== user.id ||
        attemptRef.current?.delta !== signedDelta
      ) {
        attemptRef.current = {
          userId: user.id,
          delta: signedDelta,
          key: crypto.randomUUID(),
        };
      }
      return adjustAccountCoins(user.id, {
        delta: signedDelta,
        reason: cleanReason,
        idempotency_key: attemptRef.current.key,
      });
    },
    onSuccess: (res) => {
      attemptRef.current = null;
      onUpdated(res.user);
      setConfirmOpen(false);
      setSubmitError(null);
      setAmountInput("");
      setReason("");
      gooeyToast.success(
        t("toastSuccess", {
          direction: res.delta > 0 ? "credit" : "debit",
          amount: fmt.number(Math.abs(res.delta)),
          balance: fmt.number(res.user.coinBalance),
        }),
      );
    },
    onError: (err) => {
      if (
        isAxiosError(err) &&
        err.response &&
        err.response.status >= 400 &&
        err.response.status < 500
      ) {
        attemptRef.current = null;
      }
      const msg = getAccountActionError(err, errorsT, t("toastFailed"));
      setSubmitError(msg);
      gooeyToast.error(msg);
    },
  });

  const deltaDisplay =
    signedDelta > 0
      ? `+${fmt.number(signedDelta)}`
      : signedDelta < 0
        ? `-${fmt.number(Math.abs(signedDelta))}`
        : "0";

  const deltaTone =
    signedDelta > 0
      ? "text-(--rolecue-status-on-ink)"
      : signedDelta < 0
        ? "text-destructive"
        : "text-muted-foreground";

  const formContent = (
    <form
      className={
        compact
          ? "space-y-4 rounded-xl border bg-card p-4"
          : "space-y-4 rounded-xl border bg-card p-5"
      }
      onSubmit={(e) => {
        e.preventDefault();
        if (!validAmount || exceedsBalance || !validReason || mut.isPending)
          return;
        setSubmitError(null);
        setConfirmOpen(true);
      }}
    >
      {!compact && (
        <div>
          <h2 className="text-base font-semibold text-foreground">
            {t("title")}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("description")}
          </p>
        </div>
      )}

      <div
        role="group"
        aria-label={t("directionLabel")}
        className="grid grid-cols-2 gap-2"
      >
        <Button
          type="button"
          variant={direction === "credit" ? "default" : "outline"}
          aria-pressed={direction === "credit"}
          disabled={mut.isPending}
          onClick={() => setDirection("credit")}
        >
          <Plus className="mr-1.5 size-4" aria-hidden />
          {t("credit")}
        </Button>
        <Button
          type="button"
          variant={direction === "debit" ? "destructive" : "outline"}
          aria-pressed={direction === "debit"}
          disabled={mut.isPending}
          onClick={() => setDirection("debit")}
        >
          <Minus className="mr-1.5 size-4" aria-hidden />
          {t("debit")}
        </Button>
      </div>

      <div className="space-y-2">
        <Label htmlFor="admin-coin-amount">{t("amountLabel")}</Label>
        <Input
          id="admin-coin-amount"
          type="number"
          min={1}
          max={1000000}
          step={1}
          placeholder={t("amountPlaceholder")}
          value={amountInput}
          disabled={mut.isPending}
          aria-invalid={exceedsBalance}
          aria-describedby={exceedsBalance ? "admin-coin-exceeds" : undefined}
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

      {compact && (
        <div className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/30 p-3 text-center text-xs tabular-nums">
          <div>
            <p className="text-muted-foreground">{t("currentShort")}</p>
            <p className="mt-0.5 text-sm font-semibold text-foreground">
              {fmt.number(user.coinBalance)}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">{t("adjustment")}</p>
            <p className={`mt-0.5 text-sm font-semibold ${deltaTone}`}>
              {deltaDisplay}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">{t("newBalance")}</p>
            <p
              className={`mt-0.5 text-sm font-bold ${
                exceedsBalance ? "text-destructive" : "text-foreground"
              }`}
            >
              {fmt.number(nextBalance)}
            </p>
          </div>
        </div>
      )}

      {exceedsBalance && (
        <p
          id="admin-coin-exceeds"
          role="alert"
          className="text-xs font-medium text-destructive"
        >
          {t("exceedsBalance", { balance: fmt.number(user.coinBalance) })}
        </p>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="admin-coin-reason">
          {t("reasonLabel")} <span className="text-destructive">*</span>
        </Label>
        <Textarea
          id="admin-coin-reason"
          rows={3}
          maxLength={255}
          placeholder={t("reasonPlaceholder")}
          value={reason}
          disabled={mut.isPending}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>

      <Button
        type="submit"
        variant={direction === "debit" ? "destructive" : "default"}
        className={compact ? "w-full" : "w-full sm:w-auto"}
        disabled={
          !validAmount || exceedsBalance || !validReason || mut.isPending
        }
      >
        {validAmount
          ? t("submitWithAmount", {
              direction,
              amount: fmt.number(parsedAmount),
            })
          : t("submitEmpty")}
      </Button>
    </form>
  );

  return (
    <>
      {compact ? (
        formContent
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          {formContent}
          <aside className="space-y-4 rounded-xl border bg-muted/30 p-5">
            <h3 className="text-sm font-semibold text-foreground">
              {t("previewTitle")}
            </h3>
            <div className="space-y-3 text-sm tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  {t("currentBalance")}
                </span>
                <span className="font-semibold">
                  {tKpi("coinsUnit", { count: fmt.number(user.coinBalance) })}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{t("adjustment")}</span>
                <span className={`font-semibold ${deltaTone}`}>
                  {deltaDisplay}
                </span>
              </div>
              <div className="flex items-center justify-between border-t pt-3">
                <span className="font-medium text-foreground">
                  {t("newBalance")}
                </span>
                <span
                  className={`text-base font-bold ${
                    exceedsBalance ? "text-destructive" : "text-foreground"
                  }`}
                >
                  {tKpi("coinsUnit", { count: fmt.number(nextBalance) })}
                </span>
              </div>
            </div>
            <p className="border-t pt-3 text-xs leading-relaxed text-muted-foreground">
              {t("ledgerNote")}
            </p>
          </aside>
        </div>
      )}

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!open && !mut.isPending) setConfirmOpen(false);
        }}
      >
        <DialogContent
          className="sm:max-w-md"
          onEscapeKeyDown={(event) => {
            if (mut.isPending) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (mut.isPending) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("confirmTitle", { direction })}</DialogTitle>
            <DialogDescription>
              {t("confirmDescription", {
                direction,
                amount: validAmount ? fmt.number(parsedAmount) : "0",
                name: accountName(user),
                email: user.email,
                before: fmt.number(user.coinBalance),
                after: fmt.number(nextBalance),
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1 rounded-lg border bg-muted/40 p-3 text-xs">
            <p className="font-medium text-foreground">{t("reasonLabel")}</p>
            <p className="break-words text-muted-foreground">{cleanReason}</p>
          </div>
          {submitError && (
            <p
              role="alert"
              className="rounded-lg border border-destructive/25 bg-destructive/10 p-3 text-xs text-destructive"
            >
              {submitError}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={mut.isPending}
              onClick={() => setConfirmOpen(false)}
            >
              {tCommon("actions.cancel")}
            </Button>
            <Button
              type="button"
              variant={direction === "debit" ? "destructive" : "default"}
              disabled={mut.isPending}
              aria-busy={mut.isPending}
              onClick={() => {
                if (mut.isPending) return;
                mut.mutate();
              }}
            >
              {mut.isPending && (
                <LoaderCircle
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
              )}
              {mut.isPending
                ? t("applying")
                : t("confirmAction", { direction })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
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

export function AccountConfigPanel({
  user,
  errorsT,
  onUpdated,
  compact = false,
}: {
  user: AdminAccount;
  errorsT: ReturnType<typeof useTranslations<"errors">>;
  onUpdated: (updated: AdminAccount) => void;
  compact?: boolean;
}) {
  const t = useTranslations("admin.accounts.details.configPanel");
  const tCommon = useTranslations("common");
  const fmt = useFormatters();
  const isRecruiter = user.role === "recruiter";

  const [qBankInput, setQBankInput] = useState(
    user.questionBankCustomLimit !== null
      ? String(user.questionBankCustomLimit)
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
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const qBank = parseOptionalInt(qBankInput, 1, 50000);
  const slotPrice = parseOptionalInt(slotPriceInput, 1, 1000);
  const practicePrice = parseOptionalInt(practicePriceInput, 0, 1000);
  const aiLimit = parseOptionalInt(aiLimitInput, 1, 10000);

  const effectiveNextQBank = qBank.value ?? user.questionBankDefaultLimit;
  const isBelowActiveQBank =
    isRecruiter &&
    qBank.valid &&
    effectiveNextQBank < user.questionBankActiveCount;

  const allValid = isRecruiter
    ? qBank.valid && slotPrice.valid && aiLimit.valid
    : practicePrice.valid && aiLimit.valid;

  const flagsChanged =
    JSON.stringify(featureFlags) !== JSON.stringify(user.featureFlags ?? {});

  const dirty =
    planTier !== user.planTier ||
    flagsChanged ||
    (isRecruiter
      ? qBank.value !== user.questionBankCustomLimit ||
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
      setResetConfirmOpen(false);
      gooeyToast.success(
        updated.hasCustomConfig ? t("toastSaved") : t("toastReset"),
      );
    },
    onError: (err) => {
      gooeyToast.error(getAccountActionError(err, errorsT, t("toastFailed")));
    },
  });

  const handleConfirmResetAll = () => {
    if (mut.isPending) return;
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

  const quotaFields = (
    <div className="space-y-3">
      {isRecruiter && (
        <>
          <div className="space-y-3 rounded-xl border bg-card p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <span
                  aria-hidden
                  className="grid size-8 shrink-0 place-items-center rounded-lg bg-sky-500/15 text-sky-700 dark:text-sky-300" // gate-ignore: semantic field hue (UI-RULES §1b)
                >
                  <QBankIcon className="size-4" />
                </span>
                <div>
                  <Label
                    htmlFor="admin-qbank-limit"
                    className="text-sm font-semibold"
                  >
                    {t("qBankLabel")}
                  </Label>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {t("qBankUsage", {
                      active: fmt.number(user.questionBankActiveCount),
                      limit: fmt.number(user.questionBankLimit),
                    })}
                  </p>
                </div>
              </div>
              <OverrideBadge
                isCustom={qBank.value !== null}
                customLabel={t("customOverride")}
                defaultLabel={t("systemDefaultBadge", {
                  value: fmt.number(user.questionBankDefaultLimit),
                })}
              />
            </div>

            <Progress value={qBankPct} aria-label={t("qBankUsageAria")} />

            <div className="flex items-center gap-2">
              <Input
                id="admin-qbank-limit"
                inputMode="numeric"
                placeholder="—"
                value={qBankInput}
                disabled={mut.isPending}
                aria-invalid={!qBank.valid}
                aria-describedby={
                  !qBank.valid ? "admin-qbank-limit-error" : undefined
                }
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
                  <RotateCcw className="mr-1 size-3" aria-hidden />
                  {t("defaultAction")}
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
              <p
                id="admin-qbank-limit-error"
                role="alert"
                className="text-xs text-destructive"
              >
                {t("qBankError")}
              </p>
            )}

            {isBelowActiveQBank && (
              <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                {" "}
                {/* gate-ignore: semantic warning callout */}
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden
                  />
                  <p className="leading-relaxed">
                    {t("overQuotaWarning", {
                      limit: fmt.number(effectiveNextQBank),
                      active: fmt.number(user.questionBankActiveCount),
                      excess: fmt.number(
                        user.questionBankActiveCount - effectiveNextQBank,
                      ),
                    })}
                  </p>
                </div>
                <label className="flex cursor-pointer items-center gap-2 font-medium">
                  <Checkbox
                    checked={confirmOverQuota}
                    onCheckedChange={(v) => setConfirmOverQuota(Boolean(v))}
                  />
                  {t("overQuotaConfirm")}
                </label>
              </div>
            )}
          </div>

          <OverrideFieldCard
            id="admin-slot-price"
            icon={CoinIcon}
            hue="bg-amber-500/15 text-amber-700 dark:text-amber-300" // gate-ignore: semantic field hue (UI-RULES §1b)
            label={t("slotPriceLabel")}
            hint={t("slotPriceHint")}
            value={slotPriceInput}
            defaultValue={user.interviewSlotPriceDefault}
            unit={t("coinsUnit")}
            valid={slotPrice.valid}
            errorText={t("slotPriceError")}
            disabled={mut.isPending}
            onChange={setSlotPriceInput}
          />
        </>
      )}

      {!isRecruiter && (
        <OverrideFieldCard
          id="admin-practice-price"
          icon={CoinIcon}
          hue="bg-amber-500/15 text-amber-700 dark:text-amber-300" // gate-ignore: semantic field hue (UI-RULES §1b)
          label={t("practicePriceLabel")}
          hint={t("practicePriceHint")}
          value={practicePriceInput}
          defaultValue={user.practicePriceDefault}
          unit={t("coinsUnit")}
          valid={practicePrice.valid}
          errorText={t("practicePriceError")}
          disabled={mut.isPending}
          onChange={setPracticePriceInput}
        />
      )}

      <OverrideFieldCard
        id="admin-daily-ai-limit"
        icon={BotIcon}
        hue="bg-violet-500/15 text-violet-700 dark:text-violet-300" // gate-ignore: semantic field hue (UI-RULES §1b)
        label={t("dailyAiLabel")}
        hint={t("dailyAiHint")}
        value={aiLimitInput}
        defaultValue={user.dailyAiActionsDefault}
        unit={t("dailyAiUnit")}
        valid={aiLimit.valid}
        errorText={t("dailyAiError")}
        disabled={mut.isPending}
        onChange={setAiLimitInput}
      />
    </div>
  );

  const presetsAndFlags = (
    <div className="space-y-4">
      <div className="space-y-3 rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-sm font-semibold">
            <Sparkles className="size-4 text-brand-primary-ink" aria-hidden />
            {t("presetsTitle")}
          </div>
          {planTier && (
            <Badge
              variant="outline"
              className="border-primary/35 bg-primary/10 text-xs capitalize text-brand-primary-ink"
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
                  aria-pressed={planTier === plan.id}
                  disabled={mut.isPending}
                  onClick={() => {
                    setPlanTier(plan.id);
                    setQBankInput(plan.qBank);
                    setSlotPriceInput(plan.slotPrice);
                    setAiLimitInput(plan.aiLimit);
                    setConfirmOverQuota(false);
                  }}
                  className={`cursor-pointer rounded-lg border p-3 text-left transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
                    planTier === plan.id
                      ? PLAN_STYLE[plan.id].selected
                      : "border-border bg-background"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      aria-hidden
                      className={`grid size-8 shrink-0 place-items-center rounded-lg ${PLAN_STYLE[plan.id].chip}`}
                    >
                      {(() => {
                        const PlanIcon = PLAN_STYLE[plan.id].icon;
                        return <PlanIcon className="size-4" />;
                      })()}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground">
                        {t(`plans.${plan.id}.label`)}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {t(`plans.${plan.id}.desc`)}
                      </p>
                    </div>
                  </div>
                </button>
              ))
            : CANDIDATE_PLANS.map((plan) => (
                <button
                  key={plan.id}
                  type="button"
                  aria-pressed={planTier === plan.id}
                  disabled={mut.isPending}
                  onClick={() => {
                    setPlanTier(plan.id);
                    setPracticePriceInput(plan.practicePrice);
                    setAiLimitInput(plan.aiLimit);
                  }}
                  className={`cursor-pointer rounded-lg border p-3 text-left transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
                    planTier === plan.id
                      ? PLAN_STYLE[plan.id].selected
                      : "border-border bg-background"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      aria-hidden
                      className={`grid size-8 shrink-0 place-items-center rounded-lg ${PLAN_STYLE[plan.id].chip}`}
                    >
                      {(() => {
                        const PlanIcon = PLAN_STYLE[plan.id].icon;
                        return <PlanIcon className="size-4" />;
                      })()}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground">
                        {t(`plans.${plan.id}.label`)}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {t(`plans.${plan.id}.desc`)}
                      </p>
                    </div>
                  </div>
                </button>
              ))}
        </div>
      </div>

      <div className="space-y-3 rounded-xl border bg-card p-5">
        <div>
          <p className="text-sm font-semibold text-foreground">
            {t("flagsTitle")}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("flagsDescription")}
          </p>
        </div>
        <div className="space-y-2.5">
          {(isRecruiter ? RECRUITER_FLAG_KEYS : CANDIDATE_FLAG_KEYS).map(
            (flagKey) => {
              const enabled = featureFlags[flagKey] !== false;
              return (
                <label
                  key={flagKey}
                  className={`flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-l-4 p-3 transition-colors hover:bg-muted/40 ${
                    enabled
                      ? "border-l-emerald-500 bg-emerald-500/5" // gate-ignore: semantic on state (UI-RULES §1b)
                      : "border-l-rose-500 bg-rose-500/5" // gate-ignore: semantic off state (UI-RULES §1b)
                  }`}
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <Power
                        aria-hidden
                        className={`size-3.5 ${enabled ? "text-emerald-600" : "text-rose-600"}`} // gate-ignore: semantic on/off state (UI-RULES §1b)
                      />
                      {t(`flags.${flagKey}.label`)}
                      <HelpTip label={t(`flags.${flagKey}.label`)}>
                        {t(`flags.${flagKey}.desc`)}
                      </HelpTip>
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
                          delete next[flagKey];
                        } else {
                          next[flagKey] = false;
                        }
                        return next;
                      });
                    }}
                  />
                </label>
              );
            },
          )}
        </div>
      </div>

      <div className="space-y-1.5 rounded-xl border bg-card p-5">
        <Label htmlFor="admin-config-reason" className="text-xs font-semibold">
          {t("auditNoteLabel")}
        </Label>
        <Input
          id="admin-config-reason"
          maxLength={255}
          placeholder={t("auditNotePlaceholder")}
          value={reason}
          disabled={mut.isPending}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
    </div>
  );

  return (
    <>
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
            max_active_job_postings: null,
            interview_slot_price_coins: isRecruiter ? slotPrice.value : null,
            practice_price_coins: !isRecruiter ? practicePrice.value : null,
            daily_ai_actions_limit: aiLimit.value,
            plan_tier: planTier,
            feature_flags: featureFlags,
            reason: reason.trim() || "Admin per-user configuration override",
          });
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-3">
          <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
            {t("title")}
            <HelpTip label={t("title")}>{t("banner")}</HelpTip>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {user.hasCustomConfig && (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={mut.isPending}
                onClick={() => setResetConfirmOpen(true)}
              >
                <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
                {t("resetAll")}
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
              aria-busy={mut.isPending}
            >
              {mut.isPending && (
                <LoaderCircle
                  className="mr-1.5 size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
              )}
              {mut.isPending ? t("saving") : t("save")}
            </Button>
          </div>
        </div>

        {compact ? (
          <div className="space-y-4">
            {presetsAndFlags}
            {quotaFields}
          </div>
        ) : (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            {quotaFields}
            {presetsAndFlags}
          </div>
        )}
      </form>

      <Dialog
        open={resetConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !mut.isPending) setResetConfirmOpen(false);
        }}
      >
        <DialogContent
          className="sm:max-w-md"
          onEscapeKeyDown={(event) => {
            if (mut.isPending) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (mut.isPending) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("resetConfirmTitle")}</DialogTitle>
            <DialogDescription>
              {t("resetConfirmDescription", {
                name: accountName(user),
                email: user.email,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={mut.isPending}
              onClick={() => setResetConfirmOpen(false)}
            >
              {tCommon("actions.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={mut.isPending}
              aria-busy={mut.isPending}
              onClick={handleConfirmResetAll}
            >
              {mut.isPending && (
                <LoaderCircle
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
              )}
              {mut.isPending ? t("resetting") : t("resetConfirmAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// Explanations live behind this icon, so the page stays quiet and the text is one hover away.
function HelpTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            className="grid size-5 shrink-0 cursor-help place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Info className="size-4" aria-hidden />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs text-xs leading-relaxed">
          {children}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function OverrideBadge({
  isCustom,
  customLabel,
  defaultLabel,
}: {
  isCustom: boolean;
  customLabel: string;
  defaultLabel: string;
}) {
  return isCustom ? (
    <Badge
      variant="outline"
      className="shrink-0 border-primary/35 bg-primary/10 text-xs font-medium text-brand-primary-ink"
    >
      {customLabel}
    </Badge>
  ) : (
    <Badge variant="outline" className="shrink-0 text-xs font-normal">
      {defaultLabel}
    </Badge>
  );
}

function OverrideFieldCard({
  id,
  icon: FieldIcon,
  hue,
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
  icon: typeof QBankIcon;
  hue: string;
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
  const t = useTranslations("admin.accounts.details.configPanel");
  const fmt = useFormatters();
  const isCustom = value.trim() !== "";
  return (
    <div
      className={`space-y-2 rounded-xl border border-l-4 bg-card p-4 ${isCustom ? "border-l-amber-500" : "border-l-transparent"}`} // gate-ignore: semantic override state (UI-RULES §1b)
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            aria-hidden
            className={`grid size-8 shrink-0 place-items-center rounded-lg ${hue}`}
          >
            <FieldIcon className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Label htmlFor={id} className="text-sm font-semibold">
                {label}
              </Label>
              <HelpTip label={label}>{hint}</HelpTip>
            </div>
          </div>
        </div>
        <OverrideBadge
          isCustom={isCustom}
          customLabel={t("customOverride")}
          defaultLabel={t("defaultUnitBadge", {
            value: fmt.number(defaultValue),
            unit,
          })}
        />
      </div>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          inputMode="numeric"
          placeholder="—"
          value={value}
          disabled={disabled}
          aria-invalid={!valid}
          aria-describedby={!valid ? `${id}-error` : undefined}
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
            <RotateCcw className="mr-1 size-3" aria-hidden />
            {t("defaultAction")}
          </Button>
        )}
      </div>
      {!valid && (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {errorText}
        </p>
      )}
    </div>
  );
}

export function AccountAuditHistoryPanel({
  viewerId,
  userId,
}: {
  viewerId: string;
  userId: string;
}) {
  const t = useTranslations("admin.accounts.details.historyPanel");
  const tKpi = useTranslations("admin.accounts.details.kpi");
  const tCommon = useTranslations("common");
  const fmt = useFormatters();
  const query = useQuery({
    queryKey: accountsKeys.auditLogs(viewerId, userId),
    queryFn: ({ signal }) => listAccountAuditLogs(userId, signal),
    staleTime: 0,
  });

  if (query.isPending) {
    return (
      <div role="status" className="space-y-3">
        <span className="sr-only">{t("loading")}</span>
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-20 w-full rounded-xl" />
        ))}
      </div>
    );
  }
  if (query.isError) {
    return (
      <ErrorState
        variant="inline"
        description={t("loadFailed")}
        onRetry={() => void query.refetch()}
        retryLabel={tCommon("actions.retry")}
        isRetrying={query.isFetching}
      />
    );
  }
  const logs = query.data ?? [];
  if (logs.length === 0) {
    return (
      <EmptyState
        variant="dashed"
        icons={[History]}
        title={t("emptyTitle")}
        description={t("emptyDescription")}
      />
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
                        ? "gap-1 border-(--rolecue-cue-green)/35 bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink)"
                        : "gap-1 border-destructive/35 bg-destructive/10 text-destructive"
                    }
                  >
                    {delta >= 0 ? (
                      <Plus className="size-3" aria-hidden />
                    ) : (
                      <Minus className="size-3" aria-hidden />
                    )}
                    {delta >= 0
                      ? `+${tKpi("coinsUnit", { count: fmt.number(delta) })}`
                      : `-${tKpi("coinsUnit", { count: fmt.number(Math.abs(delta)) })}`}
                  </Badge>
                ) : entry.action === "account_lock" ? (
                  <Badge
                    variant="outline"
                    className="gap-1 border-destructive/35 bg-destructive/10 text-destructive"
                  >
                    <Lock className="size-3" aria-hidden />
                    {t("accountLock")}
                  </Badge>
                ) : entry.action === "account_unlock" ? (
                  <Badge
                    variant="outline"
                    className="gap-1 border-(--rolecue-cue-green)/35 bg-(--rolecue-status-on-bg) text-(--rolecue-status-on-ink)"
                  >
                    <Unlock className="size-3" aria-hidden />
                    {t("accountUnlock")}
                  </Badge>
                ) : entry.action.startsWith("entitlement_") ? (
                  <Badge
                    variant="outline"
                    className="gap-1 border-primary/35 bg-primary/10 text-brand-primary-ink"
                  >
                    <KeyRound className="size-3" aria-hidden />
                    {t("entitlementUpdate")}
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="gap-1 border-primary/35 bg-primary/10 text-brand-primary-ink"
                  >
                    <SlidersHorizontal className="size-3" aria-hidden />
                    {t("configUpdate")}
                  </Badge>
                )}
                <span className="font-medium text-foreground">
                  {t("byActor", { name: entry.actor_admin_name })}
                </span>
              </div>
              <time
                dateTime={entry.created_at.toISOString()}
                className="text-xs text-muted-foreground tabular-nums"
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
                    className="rounded border bg-muted/40 px-2 py-0.5 font-mono text-xs text-foreground"
                  >
                    {key}: {formatAuditValue(before[key], t("defaultValue"))} →{" "}
                    {formatAuditValue(after[key], t("defaultValue"))}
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

function formatAuditValue(v: unknown, defaultText: string): string {
  if (v === null || v === undefined) return defaultText;
  if (typeof v === "object") {
    const entries = Object.entries(v as Record<string, unknown>);
    if (entries.length === 0) return "{}";
    return entries.map(([k, val]) => `${k}=${String(val)}`).join(", ");
  }
  return String(v);
}
