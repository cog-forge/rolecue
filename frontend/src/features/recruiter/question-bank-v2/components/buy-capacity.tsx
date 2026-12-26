"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { cn } from "@/lib/utils";
import { Coins, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getWallet, walletKeys } from "@/features/billing/api/wallet";
import { AddCoinsDialog } from "@/features/billing/components/wallet-purchase";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { isAxiosError } from "axios";
import { invalidateQuestionBankCaches } from "../api/invalidate";
import { purchaseCapacity } from "../api/qbank2";
import { useCapacityStatus } from "./capacity-notice";

// Price of Question Bank capacity: one coin buys this many more questions for CAPACITY_DAYS. The API holds
// the same numbers (qbank2.QuestionsPerCoin, qbank2.CapacityPeriodDays) and returns them.
export const QUESTIONS_PER_COIN = 100;
export const MAX_COINS_PER_PURCHASE = 1000;
export const CAPACITY_DAYS = 30;
const GRACE_DAYS = 14;
const PURGE_DAYS = 30;

/** "Buy more" on the usage banner: pay interview coins for 30 days of extra active-question capacity. */
export function BuyCapacityButton({
  limit,
  label = "buy",
}: {
  limit: number;
  /** "again" beside an expiry warning, so it reads apart from the banner's own button. */
  label?: "buy" | "again";
}) {
  const t = useTranslations("qbank.capacity");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const fmt = useFormatters();
  const [open, setOpen] = useState(false);
  const [addingCoins, setAddingCoins] = useState(false);
  const [text, setText] = useState("1");
  const coins = Number(text);
  const valid =
    text.trim() !== "" &&
    Number.isInteger(coins) &&
    coins >= 1 &&
    coins <= MAX_COINS_PER_PURCHASE;
  const questions = valid ? coins * QUESTIONS_PER_COIN : 0;

  const wallet = useQuery({
    queryKey: walletKeys.wallet(user.id),
    queryFn: ({ signal }) => getWallet(signal),
    enabled: open,
    refetchOnMount: "always",
    retry: false,
  });
  const balance = wallet.data?.balance;
  const short = valid && balance !== undefined && coins > balance;

  // Renewing starts the new period where the running one ends, so no paid day is lost.
  const capacity = useCapacityStatus();
  const until = capacity.data?.blocks.reduce<string | null>(
    (latest, block) =>
      !latest || block.expires_at > latest ? block.expires_at : latest,
    null,
  );
  const [renewChosen, setRenewChosen] = useState(false);
  const renew = renewChosen && !!until;

  // One key per attempt: a retry after a lost response reuses it, so the API charges once.
  const attempt = useRef<{ choice: string; key: string } | null>(null);
  const buy = useMutation({
    mutationFn: () => {
      const choice = `${coins}:${renew}`;
      if (attempt.current?.choice !== choice)
        attempt.current = { choice, key: crypto.randomUUID() };
      return renew
        ? purchaseCapacity(coins, attempt.current.key, true)
        : purchaseCapacity(coins, attempt.current.key);
    },
    onSuccess: (r) => {
      attempt.current = null;
      void invalidateQuestionBankCaches(cache, user.id, "items");
      void cache.invalidateQueries({ queryKey: walletKeys.all(user.id) });
      setOpen(false);
      setText("1");
      gooeyToast.success(
        t("bought", { questions: r.questions, limit: r.limit }),
      );
    },
    onError: (e) => {
      // An answer from the API means it refused and charged nothing, so the next try is a new purchase. With no
      // answer (network lost) the purchase may have gone through: the retry keeps its key and cannot charge twice.
      if (isAxiosError(e) && e.response) attempt.current = null;
      gooeyToast.error(errorMessage(e));
    },
  });

  const step = (delta: number) =>
    setText(
      String(
        Math.min(
          MAX_COINS_PER_PURCHASE,
          Math.max(1, (valid ? coins : 1) + delta),
        ),
      ),
    );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && buy.isPending) return;
        setOpen(next);
        if (!next) buy.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          className="h-8 cursor-pointer gap-1.5 border-transparent bg-brand-secondary font-semibold text-brand-secondary-foreground hover:bg-brand-primary hover:text-brand-primary-foreground"
        >
          <Coins className="size-3.5" aria-hidden />
          {t(label)}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !short && !buy.isPending) buy.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
            <DialogDescription>
              {t("description", {
                perCoin: QUESTIONS_PER_COIN,
                price: fmt.coins(1),
                days: CAPACITY_DAYS,
              })}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <Label
              htmlFor="cap-coins"
              className="after:ml-0.5 after:text-destructive after:content-['*']"
            >
              {t("coinsLabel")}
            </Label>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={t("less")}
                onClick={() => step(-1)}
                disabled={buy.isPending || !valid || coins <= 1}
              >
                <Minus className="size-4" aria-hidden />
              </Button>
              <Input
                id="cap-coins"
                type="number"
                required
                min={1}
                max={MAX_COINS_PER_PURCHASE}
                step={1}
                inputMode="numeric"
                value={text}
                onChange={(e) => setText(e.target.value)}
                aria-describedby="cap-coins-hint"
                className="text-center tabular-nums"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={t("more")}
                onClick={() => step(1)}
                disabled={
                  buy.isPending || (valid && coins >= MAX_COINS_PER_PURCHASE)
                }
              >
                <Plus className="size-4" aria-hidden />
              </Button>
            </div>
            <p
              id="cap-coins-hint"
              role={text !== "" && !valid ? "alert" : undefined}
              className={
                text !== "" && !valid
                  ? "text-xs text-destructive"
                  : "text-xs text-muted-foreground"
              }
            >
              {t("coinsHint", { max: MAX_COINS_PER_PURCHASE })}
            </p>
          </div>

          {until && (
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">{t("when")}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {[false, true].map((later) => (
                  <label
                    key={String(later)}
                    className={cn(
                      "flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm",
                      renew === later &&
                        "border-brand-primary bg-brand-primary/10",
                    )}
                  >
                    <input
                      type="radio"
                      name="cap-when"
                      className="mt-0.5 cursor-pointer accent-brand-primary"
                      checked={renew === later}
                      onChange={() => setRenewChosen(later)}
                    />
                    <span>
                      {later
                        ? t("renewFrom", {
                            date: fmt.date(until, "calendarDay"),
                          })
                        : t("startNow")}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <dl className="space-y-1.5 rounded-xl bg-muted p-3 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{t("youGet")}</dt>
              <dd className="font-medium tabular-nums">
                {valid ? t("plusQuestions", { n: questions }) : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">
                {t(renew ? "currentLimit" : "newLimit")}
              </dt>
              <dd className="font-medium tabular-nums">
                {/* A renewal starts later, so paying now does not raise the limit yet. */}
                {renew ? limit : valid ? limit + questions : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{t("yourBalance")}</dt>
              <dd className="font-medium tabular-nums">
                {wallet.isPending
                  ? "…"
                  : balance === undefined
                    ? t("balanceUnavailable")
                    : fmt.coins(balance)}
              </dd>
            </div>
          </dl>

          {short && (
            <p role="alert" className="text-sm text-destructive">
              {t("notEnough")}{" "}
              <Button
                type="button"
                variant="link"
                className="h-auto p-0"
                onClick={() => setAddingCoins(true)}
              >
                {t("addCoins")}
              </Button>
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {t("expiryRule", { grace: GRACE_DAYS, purge: PURGE_DAYS })}
          </p>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={buy.isPending}
              onClick={() => setOpen(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={!valid || short || buy.isPending}
              className="cursor-pointer bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
            >
              {valid ? t("confirm", { coins }) : t("confirmEmpty")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
      <AddCoinsDialog
        open={addingCoins}
        onOpenChange={setAddingCoins}
        userId={user.id}
        role="recruiter"
      />
    </Dialog>
  );
}
