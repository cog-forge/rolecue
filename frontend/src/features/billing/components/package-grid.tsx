"use client";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";

import {
  Coins,
  ArrowUpRight,
  Loader2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CoinIcon } from "@/components/icons/coin-icon";
import { Skeleton } from "@/components/ui/skeleton";
import type { CoinPackage } from "../schemas/wallet-schema";
import { cn } from "@/lib/utils";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useTranslations } from "next-intl";

interface PackageGridProps {
  packages?: CoinPackage[];
  isLoading: boolean;
  isFetching: boolean;
  error: Error | null;
  onRefresh: () => void;
  onCheckout: (pkg: CoinPackage) => void;
  isCheckingOut: boolean;
  checkingOutPackageId?: string | null;
  checkoutError?: string | null;
}

export function PackageGrid({
  packages,
  isLoading,
  isFetching,
  error,
  onRefresh,
  onCheckout,
  isCheckingOut,
  checkingOutPackageId,
  checkoutError,
}: PackageGridProps) {
  const fmt = useFormatters();
  const t = useTranslations("candidate.billing");
  const activePackages =
    packages?.filter((pkg) => pkg.is_active !== false) ?? [];
  return (
    <div className="space-y-4">
      {checkoutError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {checkoutError}
        </div>
      )}
      {isLoading ? (
        <div
          role="status"
          aria-label={t("packages.loading")}
          className="grid gap-3 sm:grid-cols-3"
        >
          {[1, 2, 3].map((i) => (
            <Card key={i} className="min-h-64 rounded-xl p-5">
              <Skeleton className="h-6 w-28 motion-reduce:animate-none" />
              <Skeleton className="mt-8 h-16 w-36 motion-reduce:animate-none" />
              <Skeleton className="h-8 w-28 motion-reduce:animate-none" />
              <Skeleton className="mt-auto h-11 w-full motion-reduce:animate-none" />
            </Card>
          ))}
        </div>
      ) : error ? (
        <ErrorState
          variant="inline"
          title={t("packages.loadError")}
          description={t("packages.loadErrorHint")}
          onRetry={onRefresh}
          isRetrying={isFetching}
          retryLabel={t("packages.retryLoading")}
        />
      ) : activePackages.length === 0 ? (
        <EmptyState
          icons={[Coins]}
          title={t("packages.emptyTitle")}
          description={t("packages.emptyHint")}
          action={{
            label: t("packages.retryLoading"),
            onClick: onRefresh,
            icon: RefreshCw,
            variant: "outline",
          }}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          {activePackages.map((pkg, index) => {
            const accent = index % 3 === 1;
            const dark = index % 3 === 2;
            const isPreparing =
              isCheckingOut && checkingOutPackageId === pkg.id;
            return (
              <Card
                key={pkg.id}
                className={cn(
                  "group relative min-h-64 overflow-hidden rounded-xl border p-0 shadow-none transition-shadow duration-200 hover:shadow-md motion-reduce:transition-none",
                  accent
                    ? "border-primary bg-primary text-primary-foreground"
                    : dark
                      ? "border-foreground bg-foreground text-background"
                      : "border-brand-primary/25 bg-brand-secondary/35 text-foreground",
                )}
              >
                <PackageArtwork variant={index % 3} />
                <CardContent className="relative z-10 flex h-full flex-1 flex-col p-5">
                  <h3 className="text-sm font-medium opacity-85">{pkg.name}</h3>
                  <div className="mt-5 flex items-center gap-2">
                    <CoinIcon className="size-5" />
                    <span className="text-lg font-semibold tabular-nums">
                      {t("coinsAmount", {
                        amount: fmt.coinAmount(pkg.coin_amount),
                      })}
                    </span>
                  </div>
                  <p className="mt-4 text-3xl font-semibold tracking-tight tabular-nums sm:text-2xl">
                    {fmt.vndAmount(pkg.price_vnd)}
                    <span className="ml-1 text-sm font-medium">VND</span>
                  </p>
                  <div className="mt-auto pt-6">
                    <Button
                      type="button"
                      variant={accent || dark ? "secondary" : "default"}
                      disabled={isCheckingOut}
                      aria-busy={isPreparing}
                      onClick={() => onCheckout(pkg)}
                      className="h-11 w-full justify-between rounded-lg"
                      aria-label={
                        isPreparing
                          ? undefined
                          : t("packages.buyAria", { name: pkg.name })
                      }
                    >
                      {isPreparing ? (
                        <>
                          {t("packages.preparing")}
                          <Loader2
                            className="size-4 animate-spin motion-reduce:animate-none"
                            aria-hidden="true"
                          />
                        </>
                      ) : (
                        <>
                          {t("packages.buy")}
                          <ArrowUpRight className="size-4" aria-hidden="true" />
                        </>
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Decorative geometry inspired by the supplied pricing reference; never an interactive control.
function PackageArtwork({ variant }: { variant: number }) {
  return (
    <svg
      viewBox="0 0 320 384"
      fill="currentColor"
      aria-hidden="true"
      className="pointer-events-none absolute -right-16 top-4 h-full w-80 opacity-[0.08] transition-transform duration-300 group-hover:-translate-y-2 group-focus-within:-translate-y-2 motion-reduce:transform-none motion-reduce:transition-none"
    >
      {variant === 0 ? (
        <>
          <circle cx="160" cy="110" r="100" />
          <ellipse cx="160" cy="270" rx="100" ry="44" />
        </>
      ) : variant === 1 ? (
        <>
          <rect
            x="40"
            y="30"
            width="150"
            height="150"
            rx="20"
            transform="rotate(15 115 105)"
          />
          <rect
            x="110"
            y="210"
            width="150"
            height="150"
            rx="20"
            transform="rotate(-15 185 285)"
          />
        </>
      ) : (
        <>
          {[0, 65, 130].map((y) => (
            <path
              key={y}
              transform={`translate(0 ${y})`}
              d="M160 35 270 145 Q280 155 270 165 L190 245 Q160 270 130 245 L50 165 Q40 155 50 145Z"
            />
          ))}
        </>
      )}
    </svg>
  );
}
