"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Plus } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CoinIcon } from "@/components/icons/coin-icon";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import type { ProductRole } from "@/config/permissions";
import { routes } from "@/config/routes";
import {
  getWallet,
  getCoinPackages,
  createDepositCheckout,
  walletKeys,
} from "../api/wallet";
import type { CoinPackage } from "../schemas/wallet-schema";
import { redirectToCheckout } from "../lib/checkout-url";
import { PackageGrid } from "./package-grid";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { useTranslations } from "next-intl";

export function WalletPurchase({
  userId,
  role,
}: {
  userId: string;
  role: ProductRole;
}) {
  const fmt = useFormatters();
  const t = useTranslations("candidate.billing.purchase");
  const [open, setOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const wallet = useQuery({
    queryKey: walletKeys.wallet(userId),
    queryFn: ({ signal }) => getWallet(signal),
    enabled: role !== "admin",
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  if (role === "admin") return null;
  const balance = wallet.data ? fmt.coinAmount(wallet.data.balance) : undefined;
  return (
    <AddCoinsDialog
      open={open}
      onOpenChange={setOpen}
      userId={userId}
      role={role}
      transactionsHref={
        role === "recruiter" ? routes.recruiter.billing : routes.billing
      }
    >
      <Tooltip open={!open && previewOpen} onOpenChange={setPreviewOpen}>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <Button
              variant="ghost"
              aria-label={
                balance === undefined || balance === null
                  ? t("buyCoins")
                  : `${balance} ${t("buyCoins")}`
              }
              className="h-9 cursor-pointer gap-2 rounded-full border border-border bg-card py-1 pr-1 pl-2.5 shadow-xs transition-colors duration-(--duration-quick) hover:bg-muted"
            >
              <CoinIcon className="size-4 shrink-0" />
              {wallet.isLoading ? (
                <Skeleton className="h-4 w-8" />
              ) : (
                <span className="max-w-24 truncate text-sm font-semibold tabular-nums text-foreground">
                  {balance ?? "—"}
                </span>
              )}
              <span
                aria-hidden
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-primary text-brand-primary-foreground"
              >
                <Plus className="size-3.5" />
              </span>
            </Button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent
          side="bottom"
          sideOffset={8}
          className="z-110 whitespace-nowrap duration-(--duration-quick) ease-(--ease-smooth-out) data-[state=closed]:animate-none motion-reduce:animate-none"
        >
          {wallet.isError ? t("tooltipUnavailable") : t("tooltip")}
        </TooltipContent>
      </Tooltip>
    </AddCoinsDialog>
  );
}

/**
 * The coin package picker and PayOS checkout. The sidebar balance opens it; other screens that
 * need coins (buying avatar slots, the transactions page) open the same dialog instead of linking
 * away. PayOS returns to the billing page, which confirms the payment, unless the caller passes a
 * returnPath: a same-origin path (with its own query) that confirms the payment itself with
 * PaymentStatusBanner, such as the interview preflight.
 */
export function AddCoinsDialog({
  open,
  onOpenChange,
  userId,
  role,
  returnPath,
  transactionsHref,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  role: "candidate" | "recruiter";
  returnPath?: string;
  // Shown from the header balance, where the transaction history is otherwise a menu away.
  transactionsHref?: string;
  children?: React.ReactNode;
}) {
  const errorsT = useTranslations("errors");
  const t = useTranslations("candidate.billing.purchase");
  const fmt = useFormatters();
  const cache = useQueryClient();
  const [pendingPackage, setPendingPackage] = useState<CoinPackage | null>(
    null,
  );
  const packages = useQuery({
    queryKey: walletKeys.packages(),
    queryFn: ({ signal }) => getCoinPackages(signal),
    enabled: open,
    staleTime: 60_000,
  });
  const checkout = useMutation({
    mutationFn: (pkg: CoinPackage) => {
      const path =
        returnPath && isSameOriginPath(returnPath)
          ? returnPath
          : role === "recruiter"
            ? routes.recruiter.billing
            : routes.billing;
      return createDepositCheckout({
        package_id: pkg.id,
        return_url: paymentReturnUrl(path, "status", "success"),
        cancel_url: paymentReturnUrl(path, "cancel", "true"),
      });
    },
    onSuccess: (data) => {
      // The schema already refused any other host; this checks again at the point of navigation.
      redirectToCheckout(data.checkout_url);
    },
  });
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && checkout.isPending) return;
          if (!next) setPendingPackage(null);
          onOpenChange(next);
          if (next) {
            if (!checkout.isPending) checkout.reset();
            void cache.invalidateQueries({
              queryKey: walletKeys.wallet(userId),
            });
          }
        }}
      >
        {children}
        <DialogContent
          showCloseButton={!checkout.isPending}
          overlayClassName="z-100 motion-reduce:animate-none"
          className="z-100 flex min-h-96 max-h-[85dvh] w-[min(52rem,92vw)] max-w-[min(52rem,92vw)] flex-col gap-0 overflow-hidden rounded-xl p-0 sm:max-w-[min(52rem,92vw)] motion-reduce:animate-none [&>[data-slot=dialog-close]]:top-4 [&>[data-slot=dialog-close]]:right-4 [&>[data-slot=dialog-close]]:size-11"
        >
          <DialogHeader className="shrink-0 px-6 pt-6 pb-5 pr-16">
            <DialogTitle className="text-xl font-semibold tracking-tight">
              {t("dialogTitle")}
            </DialogTitle>
            <DialogDescription>{t("dialogDescription")}</DialogDescription>
            {transactionsHref && (
              <Link
                href={transactionsHref}
                onClick={() => onOpenChange(false)}
                className="group inline-flex min-h-11 w-fit cursor-pointer items-center gap-1.5 rounded-md text-sm font-medium text-brand-primary-ink outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {t("viewTransactions")}
                <ArrowRight
                  aria-hidden
                  className="size-4 transition-transform duration-(--duration-quick) group-hover:translate-x-0.5 motion-reduce:transition-none"
                />
              </Link>
            )}
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto overscroll-contain px-6 pb-6">
            <PackageGrid
              packages={packages.data}
              isLoading={packages.isLoading}
              isFetching={packages.isFetching}
              error={packages.error}
              onRefresh={() => void packages.refetch()}
              onCheckout={(pkg) => {
                if (checkout.isPending) return;
                checkout.reset();
                setPendingPackage(pkg);
              }}
              isCheckingOut={checkout.isPending}
              checkingOutPackageId={checkout.variables?.id}
              checkoutError={
                !pendingPackage && checkout.error
                  ? apiErrorMessage(errorsT, checkout.error)
                  : undefined
              }
            />
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={pendingPackage !== null}
        tone="primary"
        title={t("confirmTitle")}
        description={t("confirmRedirect")}
        body={
          pendingPackage ? (
            <p className="rounded-xl bg-muted px-4 py-3 text-sm font-medium text-foreground tabular-nums">
              {t("confirmSummary", {
                name: pendingPackage.name,
                coins: fmt.coins(pendingPackage.coin_amount),
                price: fmt.vnd(pendingPackage.price_vnd),
              })}
            </p>
          ) : null
        }
        cancelLabel={t("confirmCancel")}
        confirmLabel={t("confirmBuy")}
        pendingLabel={t("confirmPending")}
        pending={checkout.isPending}
        error={checkout.error ? apiErrorMessage(errorsT, checkout.error) : null}
        overlayClassName="z-110"
        contentClassName="z-110"
        onCancel={() => {
          if (checkout.isPending) return;
          checkout.reset();
          setPendingPackage(null);
        }}
        onConfirm={() => {
          if (pendingPackage && !checkout.isPending) {
            checkout.mutate(pendingPackage);
          }
        }}
      />
    </>
  );
}

// A relative path on this origin only: "//host" and "/\\host" would leave the site.
function isSameOriginPath(path: string) {
  return /^\/(?![/\\])/.test(path);
}

// Keeps the path's own query (the interview setup choices) and adds PayOS's marker to it.
function paymentReturnUrl(path: string, name: string, value: string) {
  const url = new URL(path, window.location.origin);
  url.searchParams.set(name, value);
  return url.toString();
}
