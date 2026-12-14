"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, XCircle, AlertCircle, X, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslations } from "next-intl";
import type { Transaction } from "../schemas/wallet-schema";

export const MAX_PENDING_POLLS = 5;
export const PENDING_POLL_INTERVAL_MS = 4_000;

export interface PaymentReturnEvent {
  orderCode: number;
}

interface PaymentStatusBannerProps {
  onPaymentReturn: (event: PaymentReturnEvent) => void;
  verification: {
    variables?: number;
    data?: Transaction;
    isPending: boolean;
    isError: boolean;
  };
}

export function PaymentStatusBanner({
  onPaymentReturn,
  verification,
}: PaymentStatusBannerProps) {
  const t = useTranslations("candidate.billing.paymentBanner");
  const searchParams = useSearchParams();
  const [dismissed, setDismissed] = useState<{
    key: string;
    terminal: boolean;
  } | null>(null);
  const [pollState, setPollState] = useState<{ key: string; count: number }>({
    key: "",
    count: 0,
  });
  const handledKeyRef = useRef<string | null>(null);
  const orderCode =
    searchParams.get("orderCode") || searchParams.get("order_code");
  const parsedCode =
    orderCode && /^\d+$/.test(orderCode) ? Number(orderCode) : null;
  const validCode =
    parsedCode && Number.isSafeInteger(parsedCode) && parsedCode > 0
      ? parsedCode
      : null;
  const hasPaymentReturn = [
    "status",
    "code",
    "cancel",
    "orderCode",
    "order_code",
  ].some((key) => searchParams.has(key));
  const currentKey = searchParams.toString();
  const pollCount = pollState.key === currentKey ? pollState.count : 0;

  useEffect(() => {
    if (!hasPaymentReturn || !validCode || handledKeyRef.current === currentKey)
      return;
    handledKeyRef.current = currentKey;
    onPaymentReturn({ orderCode: validCode });
  }, [currentKey, hasPaymentReturn, validCode, onPaymentReturn]);

  // Redirect parameters are untrusted. Only a matching backend result determines the outcome.
  const matchesRequest =
    validCode !== null && verification.variables === validCode;
  const checking =
    validCode !== null && (!matchesRequest || verification.isPending);
  const result =
    matchesRequest &&
    !verification.isPending &&
    !verification.isError &&
    verification.data?.payos_order_code === validCode
      ? verification.data
      : undefined;
  const isSuccess = result?.status === "success";
  const isCancelled = result?.status === "cancelled";
  const isFailed = result?.status === "failed";
  const isPending = result?.status === "pending";
  const isTerminal = isSuccess || isCancelled || isFailed;
  const canKeepOrder = validCode !== null && !isTerminal;

  // Bounded auto-poll while PayOS still reports the deposit as pending.
  useEffect(() => {
    if (
      !hasPaymentReturn ||
      !isPending ||
      validCode === null ||
      verification.isPending ||
      pollCount >= MAX_PENDING_POLLS
    )
      return;
    const timer = setTimeout(() => {
      setPollState({ key: currentKey, count: pollCount + 1 });
      onPaymentReturn({ orderCode: validCode });
    }, PENDING_POLL_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [
    currentKey,
    hasPaymentReturn,
    isPending,
    onPaymentReturn,
    pollCount,
    validCode,
    verification.isPending,
  ]);

  if (!hasPaymentReturn) return null;

  const isDismissed = dismissed?.key === currentKey;
  if (isDismissed && dismissed.terminal) return null;
  if (isDismissed && !isTerminal && validCode !== null) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-sm"
      >
        <span className="text-muted-foreground">
          {t("minimizedPending", { code: String(validCode) })}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 cursor-pointer gap-1.5"
          onClick={() => {
            setDismissed(null);
            setPollState({ key: currentKey, count: 0 });
            onPaymentReturn({ orderCode: validCode });
          }}
        >
          <RefreshCw className="size-3.5" aria-hidden="true" />
          {t("showDetails")}
        </Button>
      </div>
    );
  }
  if (isDismissed && !isTerminal) return null;

  const handleDismiss = () => {
    setDismissed({ key: currentKey, terminal: isTerminal });
    // Keep the orderCode in the URL while non-terminal so a reload or re-check never loses the deposit.
    if (canKeepOrder) return;
    if (typeof window !== "undefined") {
      try {
        const base =
          window.location.origin && window.location.origin !== "null"
            ? window.location.origin
            : "http://localhost";
        const url = new URL(window.location.href || "/", base);
        url.searchParams.delete("status");
        url.searchParams.delete("code");
        url.searchParams.delete("cancel");
        url.searchParams.delete("orderCode");
        url.searchParams.delete("order_code");
        url.searchParams.delete("checkout");
        url.searchParams.delete("id");
        window.history.replaceState(
          window.history.state,
          "",
          url.pathname + (url.search ? url.search : "") + url.hash,
        );
      } catch {
        // Safe fallback in non-standard window environments
      }
    }
  };

  if (checking || isPending) {
    const pollingActive = isPending && pollCount < MAX_PENDING_POLLS;
    const pollingStopped = isPending && pollCount >= MAX_PENDING_POLLS;
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 p-4"
      >
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
        <div className="flex-1 space-y-1.5">
          <h4 className="text-sm font-semibold">
            {checking ? t("verifyingTitle") : t("pendingTitle")}
          </h4>
          <p className="text-sm text-muted-foreground">
            {checking ? t("verifyingBody") : t("pendingBody")}
          </p>
          {pollingActive && (
            <p className="text-xs text-muted-foreground tabular-nums">
              {t("autoChecking", {
                attempt: pollCount + 1,
                max: MAX_PENDING_POLLS,
              })}
            </p>
          )}
          {pollingStopped && (
            <p className="text-xs text-muted-foreground">
              {t("autoCheckStopped")}
            </p>
          )}
          {isPending && validCode !== null && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="cursor-pointer"
              onClick={() => {
                setPollState({ key: currentKey, count: 0 });
                onPaymentReturn({ orderCode: validCode });
              }}
            >
              {t("checkAgain")}
            </Button>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="cursor-pointer"
          onClick={handleDismiss}
          aria-label={t("dismiss")}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  if (isSuccess) {
    return (
      <div
        role="alert"
        aria-live="polite"
        className="relative overflow-hidden rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-900 shadow-sm dark:bg-emerald-950/30 dark:text-emerald-200 transition-all duration-300"
      >
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 mt-0.5 rounded-full bg-emerald-500/20 p-1 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5 animate-in zoom-in-75 duration-300" />
          </div>
          <div className="flex-1 space-y-1">
            <h4 className="text-sm font-semibold tracking-tight text-emerald-900 dark:text-emerald-100">
              {t("successTitle")}
            </h4>
            <p className="text-sm text-emerald-800/90 dark:text-emerald-300/90">
              {orderCode
                ? t("successOrder", { code: orderCode })
                : t("success")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleDismiss}
            aria-label={t("dismiss")}
            className="h-8 w-8 p-0 text-emerald-800 hover:bg-emerald-500/20 hover:text-emerald-950 dark:text-emerald-300 dark:hover:bg-emerald-500/20 dark:hover:text-emerald-100"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  }

  if (isCancelled) {
    return (
      <div
        role="alert"
        aria-live="polite"
        className="relative overflow-hidden rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-amber-900 shadow-sm dark:bg-amber-950/30 dark:text-amber-200 transition-all duration-300"
      >
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 mt-0.5 rounded-full bg-amber-500/20 p-1 text-amber-600 dark:text-amber-400">
            <AlertCircle className="h-5 w-5" />
          </div>
          <div className="flex-1 space-y-1">
            <h4 className="text-sm font-semibold tracking-tight text-amber-900 dark:text-amber-100">
              {t("cancelledTitle")}
            </h4>
            <p className="text-sm text-amber-800/90 dark:text-amber-300/90">
              {orderCode
                ? t("cancelledOrder", { code: orderCode })
                : t("cancelled")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleDismiss}
            aria-label={t("dismiss")}
            className="h-8 w-8 p-0 text-amber-800 hover:bg-amber-500/20 hover:text-amber-950 dark:text-amber-300 dark:hover:bg-amber-500/20 dark:hover:text-amber-100"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="relative overflow-hidden rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-destructive shadow-sm dark:bg-destructive/15 transition-all duration-300"
    >
      <div className="flex items-start gap-3">
        <div className="flex-shrink-0 mt-0.5 rounded-full bg-destructive/20 p-1 text-destructive">
          <XCircle className="h-5 w-5" />
        </div>
        <div className="flex-1 space-y-1">
          <h4 className="text-sm font-semibold tracking-tight">
            {result?.status === "failed"
              ? t("failedTitle")
              : t("unverifiedTitle")}
          </h4>
          <p className="text-sm opacity-90">
            {orderCode ? t("failedOrder", { code: orderCode }) : t("failed")}
          </p>
          {validCode && !result && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onPaymentReturn({ orderCode: validCode })}
            >
              {t("checkAgain")}
            </Button>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleDismiss}
          aria-label={t("dismiss")}
          className="h-8 w-8 p-0 text-destructive hover:bg-destructive/20"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
