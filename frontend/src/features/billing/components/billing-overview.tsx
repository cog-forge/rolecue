"use client";

import { Suspense, useCallback, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw, ShieldAlert } from "lucide-react";
import { FadeUp } from "@/components/amicro/fade-up";
import { CoinIcon } from "@/components/icons/coin-icon";
import { Button } from "@/components/ui/button";
import { DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  getTransactions,
  getWallet,
  syncDepositStatus,
  walletKeys,
} from "../api/wallet";
import {
  PaymentStatusBanner,
  type PaymentReturnEvent,
} from "./payment-status-banner";
import { TransactionHistory } from "./transaction-history";
import { WalletCsvExport } from "./wallet-csv-export";
import { AddCoinsDialog } from "./wallet-purchase";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useTranslations } from "next-intl";

export function BillingOverview() {
  const fmt = useFormatters();
  const t = useTranslations("candidate.billing");
  const user = useSessionUser();
  const queryClient = useQueryClient();

  const wallet = useQuery({
    queryKey: walletKeys.wallet(user.id),
    queryFn: ({ signal }) => getWallet(signal),
    enabled: user.role !== "admin",
    staleTime: 30_000,
  });

  const [page, setPage] = useState(1);
  const [addingCoins, setAddingCoins] = useState(false);
  const pageSize = 20;
  const transactionsQuery = useQuery({
    queryKey: walletKeys.transactions(user.id, page, pageSize),
    queryFn: ({ signal }) => getTransactions(page, pageSize, signal),
    enabled: user.role !== "admin",
    staleTime: 15_000,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === user.id ? previous : undefined,
  });

  // PayOS Return State Sync Mutation
  const syncMutation = useMutation({
    mutationFn: (code: number) => syncDepositStatus(code),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: walletKeys.all(user.id) });
      void queryClient.invalidateQueries({
        queryKey: walletKeys.wallet(user.id),
      });
      void queryClient.invalidateQueries({
        queryKey: walletKeys.transactions(user.id, page, pageSize),
      });
    },
  });

  const { mutate: syncPayment } = syncMutation;
  const handlePaymentReturn = useCallback(
    ({ orderCode }: PaymentReturnEvent) => {
      if (orderCode) syncPayment(orderCode);
    },
    [syncPayment],
  );

  // Admin has no personal wallet per contract
  if (user.role === "admin") {
    return (
      <section className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        <div>
          <h1 className="text-3xl sm:text-4xl sm:leading-tight leading-tight font-extrabold text-foreground">
            {t("overview.adminTitle")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("overview.adminDescription")}
          </p>
        </div>

        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-border/80 bg-muted/40 p-5 text-sm text-muted-foreground"
        >
          <ShieldAlert
            className="mt-0.5 size-5 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <h2 className="font-bold text-foreground">
              {t("overview.adminAlertTitle")}
            </h2>
            <p>{t("overview.adminAlertBody")}</p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 sm:space-y-8">
      <header className="border-b pb-6">
        <FadeUp className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
          <div className="min-w-0 space-y-2">
            <h1 className="text-3xl leading-tight font-extrabold text-balance sm:text-4xl sm:leading-tight">
              {t("overview.title")}
            </h1>
            <p className="max-w-lg text-sm leading-relaxed text-muted-foreground">
              {t("overview.description")}
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-5 gap-y-3 rounded-xl border bg-card px-4 py-3.5 sm:flex-nowrap sm:px-5 lg:w-96 lg:shrink-0">
            <div
              role="group"
              aria-label={t("overview.balanceGroup")}
              className="flex min-w-0 items-center gap-3"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-lg border border-border bg-muted/60">
                <CoinIcon className="size-6" />
              </span>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">
                  {t("overview.balance")}
                </p>
                <div className="mt-0.5 min-h-8 text-2xl leading-8 font-heading font-extrabold tabular-nums [overflow-wrap:anywhere] sm:text-3xl">
                  {wallet.data ? (
                    t("coinsAmount", {
                      amount: fmt.coinAmount(wallet.data.balance),
                    })
                  ) : wallet.isLoading ? (
                    <Skeleton className="my-1 h-6 w-20" />
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-muted-foreground">
                        {t("overview.balanceUnavailable")}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={wallet.isFetching}
                        aria-busy={wallet.isFetching}
                        className="h-7 cursor-pointer gap-1 px-2 text-xs"
                        onClick={() => void wallet.refetch()}
                      >
                        <RefreshCw
                          className={`size-3 ${wallet.isFetching ? "animate-spin motion-reduce:animate-none" : ""}`}
                          aria-hidden="true"
                        />
                        {t("balanceCard.retry")}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <AddCoinsDialog
              open={addingCoins}
              onOpenChange={setAddingCoins}
              userId={user.id}
              role={user.role}
            >
              <DialogTrigger asChild>
                <Button
                  type="button"
                  className="h-11 shrink-0 px-3.5 motion-safe:hover:-translate-y-px motion-safe:active:translate-y-px max-[359px]:w-full"
                >
                  <Plus aria-hidden="true" />
                  {t("overview.addCoins")}
                </Button>
              </DialogTrigger>
            </AddCoinsDialog>
          </div>
        </FadeUp>
      </header>

      {/* PayOS Return State Banner */}
      <Suspense fallback={null}>
        <PaymentStatusBanner
          verification={syncMutation}
          onPaymentReturn={handlePaymentReturn}
        />
      </Suspense>

      <TransactionHistory
        currentUserId={user.id}
        data={transactionsQuery.data}
        isLoading={
          transactionsQuery.isLoading || transactionsQuery.isPlaceholderData
        }
        isFetching={transactionsQuery.isFetching}
        error={transactionsQuery.error}
        page={transactionsQuery.data?.page ?? page}
        onPageChange={setPage}
        onRefresh={() => void transactionsQuery.refetch()}
        onAddCoins={() => setAddingCoins(true)}
        exportAction={
          <WalletCsvExport
            key={user.id}
            userId={user.id}
            disabled={!transactionsQuery.data?.total}
          />
        }
      />
    </div>
  );
}
