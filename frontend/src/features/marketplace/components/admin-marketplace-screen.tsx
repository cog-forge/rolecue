"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { routes } from "@/config/routes";
import { gooeyToast } from "@/components/ui/goey-toaster";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  Store,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import type { DataTableColumn } from "@/components/data-table/data-table";
import {
  PanelPagination,
  PanelTable,
} from "@/components/data-table/data-panel";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  adminAction,
  getAdminListing,
  getAdminListings,
  marketplaceKeys,
  marketplacePageSize,
} from "../api/marketplace";
import {
  listingStatusSchema,
  type AdminListing,
} from "../schemas/marketplace-schema";
import { useMarketplaceParams } from "./catalog-screen";
import {
  CoinPrice,
  ListingCopy,
  ListingPreview,
  ListingStatusBadge,
  MarketplaceBack,
  MarketplaceError,
  MarketplaceLoading,
  marketplaceRoutes,
} from "./marketplace-shared";
import { ListingActionDialog } from "./listing-action-dialog";
import { useBreadcrumbLabel } from "@/components/layout/breadcrumb-labels";
import { PageHeader } from "@/components/layout/page-header";

// Pending first: it is the queue the Admin opens this screen for.
const reviewTabs = [
  "pending",
  "active",
  "rejected",
  "suspended",
  "delisted",
  "draft",
  "all",
] as const;

export function AdminMarketplaceScreen() {
  const t = useTranslations("marketplace");
  const fmt = useFormatters();
  const user = useSessionUser();
  const { params, offset, update } = useMarketplaceParams();
  const raw = params.get("status");
  const parsed = listingStatusSchema.safeParse(raw);
  const status =
    raw === "all" ? "all" : parsed.success ? parsed.data : "pending";
  const listings = useQuery({
    queryKey: [...marketplaceKeys.admin(user.id), { status, offset }],
    queryFn: ({ signal }) => getAdminListings(status, offset, signal),
    retry: false,
  });
  const columns: DataTableColumn<AdminListing>[] = [
    {
      id: "listing",
      header: t("columns.listing"),
      cell: (item) => (
        <div className="flex min-w-0 items-center gap-3">
          <ListingPreview
            path={item.preview_url}
            title={item.title}
            className="size-12 shrink-0 rounded-lg [&_span]:hidden [&_svg]:size-5"
          />
          <span className="max-w-64 truncate font-medium" title={item.title}>
            {item.title}
          </span>
        </div>
      ),
    },
    {
      id: "seller",
      header: t("columns.seller"),
      cell: (item) => (
        <span className="block max-w-48 truncate">
          {item.seller.display_name}
        </span>
      ),
    },
    {
      id: "updated",
      header: t("columns.updated"),
      className: "text-xs text-muted-foreground",
      cell: (item) => (
        <time dateTime={item.updated_at}>
          {fmt.date(item.updated_at, "localDateTime")}
        </time>
      ),
    },
    {
      id: "price",
      header: t("columns.price"),
      cell: (item) => (
        <CoinPrice amount={item.price_coins} className="text-sm" />
      ),
    },
    {
      id: "status",
      header: t("columns.status"),
      cell: (item) => <ListingStatusBadge status={item.status} />,
    },
  ];
  return (
    <div className="w-full space-y-7 pb-10">
      <PageHeader title={t("reviewQueue")} description={t("reviewSubtitle")} />
      <div className="max-w-full overflow-x-auto">
        <SlidingTabs
          aria-label={t("status")}
          value={status}
          onValueChange={(value) => update({ status: value, offset: "0" })}
          tabs={reviewTabs.map((value) => ({
            value,
            label: value === "all" ? t("all") : t(`statusLabels.${value}`),
          }))}
          triggerClassName="min-h-11"
        />
      </div>
      {listings.isPending ? (
        <MarketplaceLoading variant="table" />
      ) : listings.isError ? (
        <MarketplaceError
          error={listings.error}
          retry={() => void listings.refetch()}
          fetching={listings.isFetching}
        />
      ) : (
        <>
          {!listings.data.items.length ? (
            <EmptyState
              icons={[ClipboardCheck]}
              cue="happy"
              title={t("queueEmpty")}
              description={t("queueEmptyDescription")}
            />
          ) : (
            <PanelTable
              rows={listings.data.items}
              columns={columns}
              getRowId={(item) => item.id}
              label={t("reviewQueue")}
              rowActionLabel={t("columns.review")}
              rowAction={(item) => (
                <Link
                  data-row-link
                  href={marketplaceRoutes.review(item.id)}
                  aria-label={t("reviewListing", { title: item.title })}
                  title={t("reviewListing", { title: item.title })}
                  className="inline-grid size-10 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <ArrowUpRight className="size-4" aria-hidden />
                </Link>
              )}
            />
          )}
          <PanelPagination
            page={Math.floor(offset / marketplacePageSize) + 1}
            pageSize={marketplacePageSize}
            total={Math.min(
              listings.data.pagination.total,
              10_000 + marketplacePageSize,
            )}
            disabled={listings.isFetching}
            onPageChange={(page) =>
              update({ offset: String((page - 1) * marketplacePageSize) })
            }
            label={t("reviewQueue")}
          />
        </>
      )}
    </div>
  );
}
export function AdminMarketplaceDetail({ id }: { id: string }) {
  const user = useSessionUser();
  const listing = useQuery({
    queryKey: marketplaceKeys.review(user.id, id),
    queryFn: ({ signal }) => getAdminListing(id, signal),
    retry: false,
  });
  useBreadcrumbLabel(id, listing.data?.title);
  return (
    <div className="w-full space-y-6 pb-10">
      <MarketplaceBack href={marketplaceRoutes.admin} />
      {listing.isPending ? (
        <MarketplaceLoading variant="detail" />
      ) : listing.isError && !listing.data ? (
        <MarketplaceError
          error={listing.error}
          retry={() => void listing.refetch()}
        />
      ) : listing.data ? (
        <ReviewListing
          key={id}
          item={listing.data}
          userId={user.id}
          reload={async () => {
            const result = await listing.refetch();
            if (result.isError) throw result.error;
            return result.data;
          }}
        />
      ) : null}
    </div>
  );
}
function ReviewListing({
  item,
  userId,
  reload,
}: {
  item: AdminListing;
  userId: string;
  reload: () => Promise<AdminListing | undefined>;
}) {
  const t = useTranslations("marketplace");
  const fmt = useFormatters();
  const cache = useQueryClient();
  const [snapshot, setSnapshot] = useState(item);
  const [action, setAction] = useState<"approve" | "reject" | "suspend" | null>(
    null,
  );
  const [reloadError, setReloadError] = useState<unknown>(null);
  const [reloading, setReloading] = useState(false);
  const stale = item.updated_at !== snapshot.updated_at;
  async function reloadLatest() {
    setReloading(true);
    setReloadError(null);
    try {
      const result = await reload();
      if (result) setSnapshot(result);
    } catch (error) {
      setReloadError(error);
    } finally {
      setReloading(false);
    }
  }
  return (
    <>
      <PageHeader
        title={snapshot.title}
        titleClassName="break-words"
        icon={Store}
        meta={
          <>
            <ListingStatusBadge status={snapshot.status} />
            <span>{t("by", { name: snapshot.seller.display_name })}</span>
          </>
        }
      />
      {stale && (
        <ErrorState
          variant="compact"
          title={t("staleTitle")}
          description={t("staleDescription")}
          onRetry={() => void reloadLatest()}
          retryLabel={t("reload")}
          isRetrying={reloading}
        />
      )}
      {reloadError !== null && (
        <MarketplaceError
          error={reloadError}
          retry={() => void reloadLatest()}
          fetching={reloading}
        />
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <div className="rounded-3xl bg-card p-5 shadow-card ring-1 ring-border/70 sm:p-6">
            <ListingCopy
              description={snapshot.description}
              personality={snapshot.default_personality}
            />
          </div>
          <section className="space-y-2 rounded-2xl bg-card p-6 shadow-card ring-1 ring-border/70">
            <h2 className="font-bold">{t("rights")}</h2>
            <p className="whitespace-pre-wrap break-words text-sm leading-7">
              {snapshot.rights_note}
            </p>
          </section>
          {snapshot.review_note && (
            <section className="space-y-2">
              <h2 className="font-bold">{t("reviewNote")}</h2>
              <p className="whitespace-pre-wrap break-words text-sm leading-7">
                {snapshot.review_note}
              </p>
            </section>
          )}
          <dl className="grid gap-5 rounded-2xl bg-card p-6 text-sm shadow-card ring-1 ring-border/70 sm:grid-cols-2">
            {[
              {
                label: t("seller"),
                value: (
                  <Link
                    href={routes.admin.users}
                    className="underline underline-offset-4"
                  >
                    {[snapshot.seller.display_name, snapshot.seller_email]
                      .filter(Boolean)
                      .join(" · ")}
                  </Link>
                ),
              },
              {
                label: t("created"),
                value: fmt.date(snapshot.created_at, "localDateTime"),
              },
              {
                label: t("updatedAt"),
                value: fmt.date(snapshot.updated_at, "localDateTime"),
              },
              ...(snapshot.reviewed_at
                ? [
                    {
                      label: t("reviewedAt"),
                      value: fmt.date(snapshot.reviewed_at, "localDateTime"),
                    },
                  ]
                : []),
              ...(snapshot.reviewed_by
                ? [{ label: t("reviewedBy"), value: snapshot.reviewed_by }]
                : []),
              {
                label: t("imageSharingConsent"),
                value: snapshot.image_sharing_consent_at
                  ? t("imageSharingConsentGiven", {
                      date: fmt.date(
                        snapshot.image_sharing_consent_at,
                        "localDateTime",
                      ),
                      version: snapshot.image_sharing_consent_version ?? "—",
                    })
                  : t("imageSharingConsentMissing"),
              },
            ].map((row) => (
              <div key={row.label} className="min-w-0 space-y-1">
                <dt className="text-muted-foreground">{row.label}</dt>
                <dd className="font-medium break-words">{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <aside className="space-y-5 rounded-2xl bg-card p-6 shadow-card ring-1 ring-border/70 lg:sticky lg:top-header-6">
          <ListingPreview path={snapshot.preview_url} title={snapshot.title} />
          <CoinPrice amount={snapshot.price_coins} className="text-xl" />
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            {snapshot.asset_ready ? (
              <CheckCircle2
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-(--rolecue-status-on-ink)"
              />
            ) : (
              <AlertTriangle
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-destructive"
              />
            )}
            <span>
              {snapshot.asset_ready ? t("assetReady") : t("assetNotReady")}
            </span>
          </p>
          {snapshot.status === "pending" && (
            <div className="space-y-2">
              {!snapshot.image_sharing_consent_at && (
                <p role="alert" className="text-sm text-destructive">
                  {t("consentBlocksApproval")}
                </p>
              )}
              <Button
                className="min-h-11 w-full"
                disabled={
                  !snapshot.asset_ready ||
                  !snapshot.image_sharing_consent_at ||
                  stale ||
                  reloading
                }
                onClick={() => setAction("approve")}
              >
                {t("approve")}
              </Button>
              <Button
                variant="destructive"
                className="min-h-11 w-full"
                disabled={stale || reloading}
                onClick={() => setAction("reject")}
              >
                {t("reject")}
              </Button>
            </div>
          )}
          {snapshot.status === "active" && (
            <Button
              variant="destructive"
              className="min-h-11 w-full"
              disabled={stale || reloading}
              onClick={() => setAction("suspend")}
            >
              {t("suspend")}
            </Button>
          )}
          {["delisted", "suspended"].includes(snapshot.status) && (
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("terminalHint")}
            </p>
          )}
        </aside>
      </div>
      {action && (
        <ListingActionDialog
          action={action}
          targetName={snapshot.title}
          onClose={() => setAction(null)}
          onReload={() => void reloadLatest()}
          onConfirm={async (reason) => {
            const result = await adminAction(
              snapshot.id,
              action,
              snapshot.updated_at,
              reason,
            );
            setSnapshot(result);
            cache.setQueryData(
              marketplaceKeys.review(userId, result.id),
              result,
            );
            void cache.invalidateQueries({
              queryKey: marketplaceKeys.admin(userId),
            });
            gooeyToast.success(
              t(
                action === "approve"
                  ? "approved"
                  : action === "reject"
                    ? "rejected"
                    : "suspended",
              ),
            );
          }}
        />
      )}
    </>
  );
}
