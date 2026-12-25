"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslations } from "next-intl";
import { routes } from "@/config/routes";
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
  // The support address is written once, in the contact section of the Terms.
  const contact = (chunks: ReactNode) => (
    <Link
      href={`${routes.terms}#contact`}
      className="font-medium underline underline-offset-4"
    >
      {chunks}
    </Link>
  );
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
        {checking ? (
          <Loader2
            className="mt-0.5 size-5 shrink-0 animate-spin text-brand-primary-ink motion-reduce:animate-none"
            aria-hidden="true"
          />
        ) : (
          <Clock
            className="mt-0.5 size-5 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        )}
        <div className="flex-1 space-y-1.5">
          <p className="text-sm font-semibold">
            {checking ? t("verifyingTitle") : t("pendingTitle")}
          </p>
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
          size="icon-sm"
          className="cursor-pointer"
          onClick={handleDismiss}
          aria-label={t("dismiss")}
          title={t("dismiss")}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
    );
  }

  if (isSuccess) {
    return (
      <div
        role="alert"
        aria-live="polite"
        className="relative overflow-hidden rounded-xl border border-(--rolecue-cue-green)/35 bg-(--rolecue-status-on-bg) p-4 text-(--rolecue-status-on-ink) shadow-xs transition-colors duration-200 motion-reduce:transition-none"
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 shrink-0 rounded-full bg-(--rolecue-cue-green)/15 p-1 text-(--rolecue-status-on-ink)">
            <CheckCircle2
              className="size-5 animate-in zoom-in-75 duration-200 motion-reduce:animate-none"
              aria-hidden="true"
            />
          </div>
          <div className="flex-1 space-y-1">
            <p className="text-sm font-semibold tracking-tight">
              {t("successTitle")}
            </p>
            <p className="text-sm opacity-90">
              {orderCode
                ? t("successOrder", { code: orderCode })
                : t("success")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={handleDismiss}
            aria-label={t("dismiss")}
            title={t("dismiss")}
            className="cursor-pointer text-(--rolecue-status-on-ink) hover:bg-(--rolecue-cue-green)/15 hover:text-(--rolecue-status-on-ink)"
          >
            <X className="size-4" aria-hidden="true" />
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
        className="relative overflow-hidden rounded-xl border border-border bg-muted/60 p-4 text-foreground shadow-xs transition-colors duration-200 motion-reduce:transition-none"
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 shrink-0 rounded-full bg-muted p-1 text-muted-foreground">
            <AlertCircle className="size-5" aria-hidden="true" />
          </div>
          <div className="flex-1 space-y-1">
            <p className="text-sm font-semibold tracking-tight">
              {t("cancelledTitle")}
            </p>
            <p className="text-sm text-muted-foreground">
              {orderCode
                ? t("cancelledOrder", { code: orderCode })
                : t("cancelled")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={handleDismiss}
            aria-label={t("dismiss")}
            title={t("dismiss")}
            className="cursor-pointer text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="relative overflow-hidden rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-destructive shadow-xs transition-colors duration-200 motion-reduce:transition-none dark:bg-destructive/15"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 shrink-0 rounded-full bg-destructive/15 p-1 text-destructive">
          <XCircle className="size-5" aria-hidden="true" />
        </div>
        <div className="flex-1 space-y-1">
          <p className="text-sm font-semibold tracking-tight">
            {result?.status === "failed"
              ? t("failedTitle")
              : t("unverifiedTitle")}
          </p>
          <p className="text-sm opacity-90">
            {orderCode
              ? t.rich("failedOrder", { code: orderCode, contact })
              : t.rich("failed", { contact })}
          </p>
          {validCode && !result && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="cursor-pointer"
              onClick={() => onPaymentReturn({ orderCode: validCode })}
            >
              {t("checkAgain")}
            </Button>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={handleDismiss}
          aria-label={t("dismiss")}
          title={t("dismiss")}
          className="cursor-pointer text-destructive hover:bg-destructive/20"
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
