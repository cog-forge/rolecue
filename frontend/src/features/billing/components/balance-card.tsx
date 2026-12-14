"use client";

import { Coins, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Wallet as WalletType } from "../schemas/wallet-schema";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useTranslations } from "next-intl";

interface BalanceCardProps {
  wallet?: WalletType;
  isLoading: boolean;
  isFetching: boolean;
  error: Error | null;
  onRefresh: () => void;
}

export function BalanceCard({
  wallet,
  isLoading,
  isFetching,
  error,
  onRefresh,
}: BalanceCardProps) {
  const fmt = useFormatters();
  const t = useTranslations("candidate.billing.balanceCard");
  return (
    <Card className="relative overflow-hidden rounded-xl border-border/80 bg-card shadow-none">
      <CardContent className="p-6 md:p-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <span className="flex size-5 items-center justify-center rounded-full bg-primary/10 text-brand-primary-ink">
                <Wallet className="size-3" aria-hidden="true" />
              </span>
              <span>{t("label")}</span>
            </div>

            {isLoading ? (
              <div
                className="space-y-2 py-1"
                role="status"
                aria-label={t("label")}
              >
                <Skeleton className="h-10 w-36" />
                <Skeleton className="h-4 w-56" />
              </div>
            ) : error ? (
              <div className="space-y-2 py-1" role="alert">
                <p className="text-sm font-medium text-destructive">
                  {t("loadError")}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onRefresh}
                  disabled={isFetching}
                  aria-busy={isFetching}
                  className="h-8 gap-1.5 text-xs"
                >
                  <RefreshCw
                    className={`size-3.5 ${isFetching ? "animate-spin motion-reduce:animate-none" : ""}`}
                    aria-hidden="true"
                  />
                  {t("retry")}
                </Button>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-4xl font-semibold tracking-tight text-foreground tabular-nums md:text-5xl">
                    {wallet?.balance === undefined
                      ? 0
                      : fmt.coinAmount(wallet.balance)}
                  </span>
                  <span className="flex items-center gap-1 rounded-full bg-brand-secondary px-2.5 py-0.5 text-xs font-semibold text-brand-secondary-foreground">
                    <Coins className="size-3.5" aria-hidden="true" />
                    {t("unit")}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("description")}
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-col items-start gap-3 border-t border-border/60 pt-4 md:items-end md:border-t-0 md:pt-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRefresh}
              disabled={isLoading || isFetching}
              aria-busy={isFetching}
              aria-label={isFetching ? undefined : t("refreshAria")}
              className="gap-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <RefreshCw
                className={`size-3.5 ${isFetching ? "animate-spin motion-reduce:animate-none" : ""}`}
                aria-hidden="true"
              />
              <span>{isFetching ? t("refreshing") : t("refresh")}</span>
            </Button>

            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck
                className="size-3.5 text-(--rolecue-status-on-ink)"
                aria-hidden="true"
              />
              <span>{t("ledger")}</span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
