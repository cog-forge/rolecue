"use client";

import { Suspense, useCallback, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { isAxiosError } from "axios";
import { ArrowRight, Check, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import {
  FilterBar,
  FilterSelect,
  useTypedFilter,
} from "@/components/data-table/filter-bar";
import { MotionStagger, MotionStaggerItem } from "@/components/motion";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { syncDepositStatus, walletKeys } from "@/features/billing/api/wallet";
import {
  PaymentStatusBanner,
  type PaymentReturnEvent,
} from "@/features/billing/components/payment-status-banner";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  getCatalog,
  getCatalogItem,
  marketplaceKeys,
  marketplacePageSize,
  priceBands,
  type PriceBand,
} from "../api/marketplace";
import {
  catalogSortSchema,
  type CatalogItem,
} from "../schemas/marketplace-schema";
import {
  CoinPrice,
  PriceTag,
  ListingCopy,
  ListingPreview,
  MarketplaceBack,
  MarketplaceError,
  MarketplaceLoading,
  MarketplaceShell,
  marketplaceRoutes,
} from "./marketplace-shared";
import { CheckoutDialog } from "./checkout-dialog";
import { CatalogAvatarPreview } from "./catalog-avatar-preview";
import { useBreadcrumbLabel } from "@/components/layout/breadcrumb-labels";

export function useMarketplaceParams() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const rawOffset = Number(params.get("offset"));
  const offset =
    Number.isSafeInteger(rawOffset) && rawOffset >= 0 && rawOffset <= 10_000
      ? rawOffset
      : 0;
  function update(
    values: Record<string, string>,
    // Typing rewrites the current entry, so Back does not walk through half-typed words.
    history: "push" | "replace" = "push",
  ) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) {
      if (value && value !== "0") next.set(key, value);
      else next.delete(key);
    }
    router[history](`${pathname}${next.size ? `?${next}` : ""}`, {
      scroll: false,
    });
  }
  return { params, offset, update };
}
export function CatalogScreen() {
  const t = useTranslations("marketplace");
  const user = useSessionUser();
  const { params, offset, update } = useMarketplaceParams();
  const q = Array.from(params.get("q")?.trim() ?? "")
    .slice(0, 100)
    .join("");
  const [search, setSearch] = useTypedFilter(q, (value) =>
    update({ q: value, offset: "0" }, "replace"),
  );
  const parsedSort = catalogSortSchema.safeParse(params.get("sort"));
  const sort = parsedSort.success ? parsedSort.data : "newest";
  const rawPrice = params.get("price") ?? "";
  const price = Object.hasOwn(priceBands, rawPrice)
    ? (rawPrice as PriceBand)
    : null;
  const available = params.get("available") === "1";
  const filtered = Boolean(q || price || available);
  const clear = () => update({ q: "", price: "", available: "", offset: "0" });
  const filters = { q, sort, offset, price, available };
  const catalog = useQuery({
    queryKey: [...marketplaceKeys.catalog(user.id), filters],
    queryFn: ({ signal }) => getCatalog(filters, signal),
    // The avatars stay while the next ones load, so a filter does not empty the page.
    placeholderData: keepPreviousData,
    retry: false,
  });
  return (
    <MarketplaceShell>
      <FilterBar
        label={t("search")}
        search={{
          value: search,
          onChange: setSearch,
          label: t("search"),
          placeholder: t("searchPlaceholder"),
          maxLength: 100,
        }}
        count={
          catalog.data
            ? t("results", { count: catalog.data.pagination.total })
            : null
        }
        onClear={filtered ? clear : undefined}
        sort={{
          label: t("sort"),
          value: sort,
          options: catalogSortSchema.options.map((value) => ({
            value,
            label: t(value),
          })),
          onChange: (value) => update({ sort: value, offset: "0" }),
        }}
      >
        <FilterSelect
          label={t("price")}
          value={price ?? "all"}
          rest="all"
          options={[
            { value: "all", label: t("priceBand.all") },
            ...(Object.keys(priceBands) as PriceBand[]).map((band) => ({
              value: band,
              label: t(`priceBand.${band}`),
            })),
          ]}
          onChange={(value) =>
            update({ price: value === "all" ? "" : value, offset: "0" })
          }
        />
        <FilterSelect
          label={t("availability")}
          value={available ? "1" : "all"}
          rest="all"
          options={[
            { value: "all", label: t("availableAll") },
            { value: "1", label: t("availableOnly") },
          ]}
          onChange={(value) =>
            update({ available: value === "1" ? "1" : "", offset: "0" })
          }
        />
      </FilterBar>
      {catalog.isPending ? (
        <MarketplaceLoading />
      ) : catalog.isError ? (
        <MarketplaceError
          error={catalog.error}
          retry={() => void catalog.refetch()}
          fetching={catalog.isFetching}
        />
      ) : (
        <>
          {!catalog.data.items.length ? (
            <EmptyState
              icons={[Store]}
              title={filtered ? t("searchEmpty") : t("emptyTitle")}
              description={filtered ? undefined : t("emptyDescription")}
              isSearch={filtered}
              searchQuery={q}
              action={
                filtered
                  ? { label: t("clearSearch"), onClick: clear }
                  : { label: t("sell"), href: marketplaceRoutes.new }
              }
            />
          ) : (
            <MotionStagger
              key={`${q}-${sort}-${price}-${available}-${offset}`}
              className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3"
            >
              {catalog.data.items.map((item) => (
                <MotionStaggerItem key={item.id} className="h-full">
                  <CatalogCard item={item} />
                </MotionStaggerItem>
              ))}
            </MotionStagger>
          )}
          <DataTablePagination
            offset={offset}
            pageSize={marketplacePageSize}
            total={Math.min(
              catalog.data.pagination.total,
              10_000 + marketplacePageSize,
            )}
            disabled={catalog.isFetching}
            onPageChange={(page) =>
              update({ offset: String((page - 1) * marketplacePageSize) })
            }
            label={t("catalog")}
          />
        </>
      )}
    </MarketplaceShell>
  );
}
function CatalogCard({ item }: { item: CatalogItem }) {
  const t = useTranslations("marketplace");
  return (
    <article className="group h-full min-w-0 overflow-hidden rounded-2xl border bg-card transition-[transform,box-shadow,border-color] duration-(--duration-fast) hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0 shadow-card">
      <Link
        href={marketplaceRoutes.detail(item.id)}
        className="flex h-full flex-col rounded-2xl outline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <div className="relative">
          <ListingPreview
            path={item.preview_url}
            title={item.title}
            className="aspect-square rounded-none [&_img]:origin-bottom [&_img]:scale-110 [&_img]:object-cover [&_img]:object-top transition-colors duration-(--duration-fast) group-hover:bg-muted motion-reduce:transition-none"
          />
          {(item.already_owned || item.is_own_listing) && (
            <Badge className="absolute left-3 top-3 gap-1.5 bg-card text-foreground shadow-xs">
              <Check aria-hidden className="size-3.5" />
              {item.is_own_listing ? t("ownListing") : t("owned")}
            </Badge>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-3 border-t p-4">
          <div>
            <h2 className="line-clamp-2 min-h-[2.5em] text-xl leading-tight font-bold [overflow-wrap:anywhere]">
              {item.title}
            </h2>
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {t("by", { name: item.seller.display_name })}
            </p>
          </div>
          <p className="line-clamp-2 min-h-10 text-sm leading-5 text-muted-foreground [overflow-wrap:anywhere]">
            {item.description || item.default_personality}
          </p>
          <div className="mt-auto flex items-center justify-between gap-3 pt-1">
            <PriceTag amount={item.price_coins} />
            <span
              aria-hidden
              className="flex items-center gap-1 text-sm font-semibold text-brand-primary-ink"
            >
              {t("view")}
              <ArrowRight className="size-4 transition-transform duration-(--duration-fast) group-hover:translate-x-0.5 motion-reduce:transition-none" />
            </span>
          </div>
        </div>
      </Link>
    </article>
  );
}
export function CatalogDetailScreen({ id }: { id: string }) {
  const t = useTranslations("marketplace");
  const user = useSessionUser();
  const cache = useQueryClient();
  const listing = useQuery({
    queryKey: marketplaceKeys.detail(user.id, id),
    queryFn: ({ signal }) => getCatalogItem(id, signal),
    retry: false,
  });
  useBreadcrumbLabel(id, listing.data?.title);
  const paymentVerification = useMutation({
    mutationFn: syncDepositStatus,
    onSettled: () => {
      void cache.invalidateQueries({ queryKey: walletKeys.all(user.id) });
    },
  });
  const { mutate: verifyPayment } = paymentVerification;
  const handlePaymentReturn = useCallback(
    ({ orderCode }: PaymentReturnEvent) => verifyPayment(orderCode),
    [verifyPayment],
  );

  return (
    <div className="w-full space-y-6 pb-10">
      <MarketplaceBack />
      <Suspense fallback={null}>
        <PaymentStatusBanner
          onPaymentReturn={handlePaymentReturn}
          verification={paymentVerification}
        />
      </Suspense>
      {listing.isPending ? (
        <MarketplaceLoading variant="detail" />
      ) : listing.isError &&
        isAxiosError(listing.error) &&
        listing.error.response?.status === 404 ? (
        <EmptyState
          variant="card"
          icons={[Store]}
          title={t("listingGone.title")}
          description={t("listingGone.description")}
          action={{
            label: t("listingGone.back"),
            href: marketplaceRoutes.catalog,
          }}
        />
      ) : listing.isError ? (
        <MarketplaceError
          error={listing.error}
          retry={() => void listing.refetch()}
          fetching={listing.isFetching}
        />
      ) : (
        <CatalogDetail
          key={listing.data.id}
          item={listing.data}
          onReload={() => void listing.refetch()}
        />
      )}
    </div>
  );
}
function CatalogDetail({
  item,
  onReload,
}: {
  item: CatalogItem;
  onReload: () => void;
}) {
  const t = useTranslations("marketplace");
  const fmt = useFormatters();
  const [buying, setBuying] = useState(false);
  return (
    <>
      <div className="grid items-start gap-4 md:grid-cols-2">
        <CatalogAvatarPreview item={item} />
        <div className="min-w-0 space-y-7 rounded-3xl bg-card p-5 shadow-card ring-1 ring-border/70 sm:p-6">
          <header className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {t("by", { name: item.seller.display_name })}
            </p>
            <h1 className="break-words text-3xl leading-tight font-extrabold sm:text-4xl sm:leading-tight">
              {item.title}
            </h1>
            <CoinPrice
              amount={item.price_coins}
              className="font-heading text-3xl font-extrabold"
            />
          </header>
          <ListingCopy
            description={item.description}
            personality={item.default_personality}
          />
          <div className="space-y-3 border-t pt-6">
            {item.is_own_listing ? (
              <Button asChild variant="outline" className="min-h-11 w-full">
                <Link href={marketplaceRoutes.listing(item.id)}>
                  {t("ownListing")}
                </Link>
              </Button>
            ) : item.already_owned ? (
              <>
                <p className="flex items-center gap-2 text-sm font-medium">
                  <Check aria-hidden className="size-4" />
                  {t("owned")}
                </p>
                <Button asChild className="min-h-11 w-full">
                  <Link href="/avatar-studio">{t("inventory")}</Link>
                </Button>
              </>
            ) : (
              <Button
                onClick={() => setBuying(true)}
                className="min-h-12 w-full"
              >
                {t("buy", { price: fmt.coins(item.price_coins) })}
              </Button>
            )}
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("coinsOnly")}
            </p>
          </div>
        </div>
      </div>
      {buying && (
        <CheckoutDialog
          item={item}
          onClose={() => setBuying(false)}
          onReload={onReload}
        />
      )}
    </>
  );
}
