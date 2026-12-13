"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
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

// Price of Question Bank capacity: one coin buys this many more questions, for good. The API holds the same
// number (qbank2.QuestionsPerCoin) and returns it with every purchase.
export const QUESTIONS_PER_COIN = 100;
export const MAX_COINS_PER_PURCHASE = 1000;

/** "Buy more" on the usage banner: pay interview coins, get more active-question capacity at once. */
export function BuyCapacityButton({ limit }: { limit: number }) {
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

  // One key per attempt: a retry after a lost response reuses it, so the API charges once.
  const attempt = useRef<{ coins: number; key: string } | null>(null);
  const buy = useMutation({
    mutationFn: () => {
      if (attempt.current?.coins !== coins)
        attempt.current = { coins, key: crypto.randomUUID() };
      return purchaseCapacity(coins, attempt.current.key);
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
          className="h-8 cursor-pointer gap-1.5 border-brand-primary/60 bg-brand-primary/10 font-semibold text-brand-primary-ink hover:bg-brand-primary hover:text-brand-primary-foreground"
        >
          <Coins className="size-3.5" aria-hidden />
          {t("buy")}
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

          <dl className="space-y-1.5 rounded-lg border bg-muted/30 p-3 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{t("youGet")}</dt>
              <dd className="font-medium tabular-nums">
                {valid ? t("plusQuestions", { n: questions }) : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{t("newLimit")}</dt>
              <dd className="font-medium tabular-nums">
                {valid ? limit + questions : "—"}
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
          <p className="text-xs text-muted-foreground">{t("permanent")}</p>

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
