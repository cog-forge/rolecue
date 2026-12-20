"use client";

import { useId, useMemo } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, Coins, LoaderCircle } from "lucide-react";
import { CoinIcon } from "@/components/icons/coin-icon";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { routes } from "@/config/routes";
import {
  createFundCapacitySchema,
  MAX_SLOTS,
  MIN_SLOTS,
  type FundCapacityInput,
  type FundCapacityValues,
} from "../schemas/capacity-schema";
import { useFormatters } from "@/lib/i18n/use-formatters";

// Buys N interview slots in one purchase. The total is only a preview; the server charges it.
export function FundCapacityForm({
  pricePerSlot,
  walletBalance,
  pending,
  error,
  onBuyCoins,
  onSubmit,
}: {
  pricePerSlot: number;
  walletBalance?: number;
  pending: boolean;
  error: string | null;
  onBuyCoins?: () => void;
  onSubmit: (slots: number) => void;
}) {
  const fmt = useFormatters();
  const t = useTranslations("recruiter.capacity.fundForm");
  const tf = useTranslations("recruiter.capacity.fund");
  const validationT = useTranslations("recruiter.capacity.validation");
  const schema = useMemo(
    () => createFundCapacitySchema(validationT),
    [validationT],
  );
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const shortfallId = useId();
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<FundCapacityInput, unknown, FundCapacityValues>({
    resolver: zodResolver(schema),
    defaultValues: { slots: "" },
    mode: "onSubmit",
    reValidateMode: "onChange",
  });
  const typed = useWatch({ control, name: "slots" }) ?? "";
  const count = /^\d+$/.test(typed.trim()) ? Number(typed.trim()) : null;
  // Null while the count is not a valid whole number in range; the server still decides.
  const total =
    count !== null && count >= MIN_SLOTS && count <= MAX_SLOTS
      ? count * pricePerSlot
      : null;
  const shortfall =
    total !== null && walletBalance !== undefined && total > walletBalance
      ? total - walletBalance
      : 0;
  const insufficient = shortfall > 0;
  const slotError = errors.slots?.message;

  return (
    <form
      noValidate
      aria-label={t("label")}
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (insufficient) return;
        void handleSubmit((values) => onSubmit(values.slots))(event);
      }}
    >
      <div className="space-y-3">
        <label htmlFor={inputId} className="sr-only">
          {t("slots")}
        </label>
        <Input
          id={inputId}
          type="number"
          inputMode="numeric"
          min={MIN_SLOTS}
          max={MAX_SLOTS}
          step={1}
          className="h-11 max-w-40 tabular-nums"
          disabled={pending}
          aria-invalid={!!slotError || insufficient}
          aria-describedby={[
            hintId,
            slotError ? errorId : "",
            insufficient ? shortfallId : "",
          ]
            .filter(Boolean)
            .join(" ")}
          {...register("slots")}
        />
        <p id={hintId} className="text-xs text-muted-foreground">
          {t("hint", {
            min: fmt.number(MIN_SLOTS),
            max: fmt.number(MAX_SLOTS),
            price: fmt.coins(pricePerSlot),
          })}
        </p>
        {slotError && (
          <p id={errorId} role="alert" className="text-xs text-destructive">
            {slotError}
          </p>
        )}
      </div>
      <p
        className="text-sm text-muted-foreground tabular-nums"
        aria-live="polite"
      >
        {total === null
          ? t("totalEmpty")
          : (() => {
              const amount = fmt.coins(total);
              const [before, after = ""] = t("total", {
                amount: "__AMT__",
              }).split("__AMT__");
              return (
                <>
                  {before}
                  <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                    <CoinIcon className="size-4 shrink-0" />
                    {amount}
                  </span>
                  {after}
                </>
              );
            })()}
      </p>
      {insufficient && count !== null && walletBalance !== undefined && (
        <div
          id={shortfallId}
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-sm text-amber-950 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-100"
        >
          <p className="flex min-w-0 flex-1 items-start gap-2">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-300"
              aria-hidden
            />
            <span className="tabular-nums">
              {t("shortfall", {
                shortfall: fmt.coins(shortfall),
                slots: count,
                balance: fmt.coins(walletBalance),
              })}
            </span>
          </p>
          {onBuyCoins ? (
            <Button
              type="button"
              size="sm"
              className="h-9 shrink-0 cursor-pointer"
              onClick={onBuyCoins}
            >
              <Coins className="size-4" aria-hidden />
              {tf("buyCoins")}
            </Button>
          ) : (
            <Button asChild size="sm" className="h-9 shrink-0 cursor-pointer">
              <Link href={routes.recruiter.billing}>
                <Coins className="size-4" aria-hidden />
                {tf("buyCoins")}
              </Link>
            </Button>
          )}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 text-sm text-destructive"
        >
          <p>{error}</p>
          {onBuyCoins && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 shrink-0 cursor-pointer"
              onClick={onBuyCoins}
            >
              <Coins className="size-4" aria-hidden />
              {tf("buyCoins")}
            </Button>
          )}
        </div>
      )}
      <Button
        type="submit"
        className="h-11 cursor-pointer disabled:cursor-not-allowed"
        disabled={pending || insufficient}
        aria-busy={pending}
        aria-describedby={insufficient ? shortfallId : undefined}
      >
        {pending && (
          <LoaderCircle
            className="size-4 animate-spin motion-reduce:animate-none"
            aria-hidden
          />
        )}
        {pending ? t("funding") : t("submit")}
      </Button>
    </form>
  );
}
