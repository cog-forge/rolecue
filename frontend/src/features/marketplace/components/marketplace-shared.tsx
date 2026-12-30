"use client";

import { CreateButton } from "@/components/ui/create-button";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useTranslations } from "next-intl";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Clock,
  EyeOff,
  FilePenLine,
  ImageOff,
} from "lucide-react";
import { CoinIcon } from "@/components/icons/coin-icon";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import { previewSrc } from "../api/marketplace";
import type { ListingStatus } from "../schemas/marketplace-schema";
import { PageHeader } from "@/components/layout/page-header";

export const marketplaceRoutes = {
  catalog: "/marketplace",
  detail: (id: string) => `/marketplace/${encodeURIComponent(id)}`,
  own: "/marketplace/my-listings",
  new: "/marketplace/my-listings/new",
  listing: (id: string) => `/marketplace/my-listings/${encodeURIComponent(id)}`,
  admin: "/admin/marketplace",
  review: (id: string) => `/admin/marketplace/${encodeURIComponent(id)}`,
};

export function MarketplaceShell({
  children,
  own = false,
}: {
  children: React.ReactNode;
  own?: boolean;
}) {
  const t = useTranslations("marketplace");
  const router = useRouter();
  return (
    <div className="w-full space-y-8 pb-10">
      <div className="space-y-6">
        <PageHeader
          title={own ? t("myListings") : t("title")}
          actions={
            <CreateButton
              href={marketplaceRoutes.new}
              label={t("sell")}
              className="h-11"
            />
          }
        />
        <div className="flex items-center gap-2 border-b">
          <SlidingTabs
            aria-label={t("title")}
            value={own ? "own" : "catalog"}
            onValueChange={(tab) =>
              router.push(
                tab === "own"
                  ? marketplaceRoutes.own
                  : marketplaceRoutes.catalog,
              )
            }
            tabs={[
              { value: "catalog", label: t("catalog") },
              { value: "own", label: t("myListings") },
            ]}
            className="min-w-0 flex-1"
            listClassName="border-b-0"
            triggerClassName="min-h-11"
          />
          <Link
            href="/avatar-studio"
            className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm text-muted-foreground max-sm:hidden outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("studio")}
            <ArrowUpRight aria-hidden className="size-4" />
          </Link>
        </div>
      </div>
      {children}
    </div>
  );
}
export function MarketplaceLoading({
  variant = "catalog",
}: {
  variant?: "catalog" | "list" | "table" | "detail";
} = {}) {
  const t = useTranslations("marketplace");
  return (
    <div role="status" aria-label={t("loading")} className="min-h-[25rem]">
      <span className="sr-only">{t("loading")}</span>
      {variant === "detail" ? (
        <div className="grid gap-8 md:grid-cols-2 lg:gap-12">
          <Skeleton className="aspect-square w-full rounded-xl" />
          <div className="space-y-4">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-6 w-28" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-12 w-full rounded-lg" />
          </div>
        </div>
      ) : variant === "list" || variant === "table" ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, index) => (
            <div
              key={index}
              className="overflow-hidden rounded-2xl bg-card shadow-card ring-1 ring-border/70"
            >
              <Skeleton className="aspect-[5/4] w-full rounded-none" />
              <div className="space-y-2.5 p-4">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-3.5 w-1/3" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-4 w-20" />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
export function MarketplaceError({
  error,
  retry,
  fetching = false,
}: {
  error: unknown;
  retry?: () => void;
  fetching?: boolean;
}) {
  const message = useApiErrorMessage();
  return (
    <ErrorState
      description={message(error)}
      onRetry={retry}
      isRetrying={fetching}
    />
  );
}
export function MarketplaceBack({
  href = marketplaceRoutes.catalog,
}: {
  href?: string;
}) {
  const t = useTranslations("marketplace");
  return (
    <Link
      href={href}
      className="group -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm font-medium text-muted-foreground transition-colors duration-(--duration-quick) outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <ArrowLeft
        className="size-4 transition-transform duration-(--duration-quick) group-hover:-translate-x-0.5 motion-reduce:transition-none"
        aria-hidden
      />
      {href === marketplaceRoutes.admin
        ? t("reviewQueue")
        : href === marketplaceRoutes.own
          ? t("myListings")
          : t("back")}
    </Link>
  );
}
/**
 * A listing image. `heal`, given only for the viewer's own listings, is called once when the image is missing
 * and resolves true when it has stored a new one, which is then loaded under a fresh URL.
 */
export function ListingPreview({
  path,
  title,
  className,
  heal,
}: {
  path: string | null;
  title: string;
  className?: string;
  heal?: () => Promise<boolean>;
}) {
  const t = useTranslations("marketplace");
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const [healing, setHealing] = useState(false);
  const [healed, setHealed] = useState(false);
  const base = previewSrc(path);
  // The API redirects to a signed link it may cache for a minute, so a stored image needs a new URL.
  const src = base && healed ? `${base}?v=1` : base;
  async function onMissing() {
    setFailedPath(src);
    if (!heal || healed || healing) return;
    setHealing(true);
    const stored = await heal();
    setHealing(false);
    if (stored) setHealed(true);
  }
  return (
    <div
      className={cn(
        "relative flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-muted/60",
        className,
      )}
    >
      {src && failedPath !== src && !healing ? (
        <Image
          src={src}
          alt={title}
          width={640}
          height={640}
          unoptimized
          className="h-full w-full object-contain"
          onError={() => void onMissing()}
        />
      ) : (
        <div
          aria-busy={healing}
          className="flex max-w-48 flex-col items-center gap-3 p-6 text-center text-muted-foreground"
        >
          <ImageOff aria-hidden className="size-9 stroke-1" />
          <span className="text-xs leading-relaxed">
            {healing ? t("previewPreparing") : t("previewUnavailable")}
          </span>
        </div>
      )}
    </div>
  );
}
export function CoinPrice({
  amount,
  className,
}: {
  amount: number;
  className?: string;
}) {
  const fmt = useFormatters();
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-semibold tabular-nums",
        className,
      )}
    >
      <CoinIcon className="size-4 shrink-0" />
      {fmt.coins(amount)}
    </span>
  );
}
/** The price of an avatar where people compare several: the figure first, in the colour of money. */
export function PriceTag({ amount }: { amount: number }) {
  const fmt = useFormatters();
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-tone-sun-soft py-1.5 pr-4 pl-3 font-heading text-lg leading-tight font-extrabold text-tone-sun tabular-nums">
      <CoinIcon className="size-5 shrink-0" />
      {fmt.coins(amount)}
    </span>
  );
}
const statusIconMap: Record<ListingStatus, typeof CheckCircle2> = {
  active: CheckCircle2,
  pending: Clock,
  draft: FilePenLine,
  rejected: AlertCircle,
  suspended: Ban,
  delisted: EyeOff,
};

export function ListingStatusBadge({ status }: { status: ListingStatus }) {
  const t = useTranslations("marketplace.statusLabels");
  const Icon = statusIconMap[status];
  const variant =
    status === "active"
      ? "positive"
      : status === "rejected" || status === "suspended"
        ? "destructive"
        : "outline";
  return (
    <Badge
      variant={variant}
      className={cn(
        "gap-1.5 rounded-full px-2.5 py-1",
        status === "pending" &&
          "border-tone-sun/25 bg-tone-sun-soft text-tone-sun",
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {t(status)}
    </Badge>
  );
}
export function ListingCopy({
  description,
  personality,
}: {
  description: string | null;
  personality: string;
}) {
  const t = useTranslations("marketplace");
  return (
    <div className="space-y-7">
      <section className="space-y-2">
        <h2 className="font-bold">{t("description")}</h2>
        <p className="whitespace-pre-wrap break-words text-sm leading-7 text-muted-foreground">
          {description || t("noDescription")}
        </p>
      </section>
      <section className="space-y-2 border-t pt-6">
        <h2 className="font-bold">{t("personality")}</h2>
        <p className="whitespace-pre-wrap break-words text-sm leading-7 text-muted-foreground">
          {personality}
        </p>
      </section>
    </div>
  );
}
