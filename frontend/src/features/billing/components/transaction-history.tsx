"use client";

import { useId, useState, type ComponentProps, type ReactNode } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  CircleAlert,
  CircleCheck,
  Clock,
  Plus,
  Receipt,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { LiquidDots } from "@/components/amicro/liquid-dots";
import { PanelPagination } from "@/components/data-table/data-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { TableSkeleton } from "@/components/ui/skeleton-presets";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import {
  classifyTransaction,
  postedCoinDelta,
} from "../lib/classify-transaction";
import { describeTransaction } from "../lib/describe-transaction";
import type {
  TransactionPage,
  TransactionStatus,
} from "../schemas/wallet-schema";

const filters = ["all", "in", "out", "topup", "spend", "trade"] as const;
type FilterTab = (typeof filters)[number];

const statusStyles: Record<
  TransactionStatus,
  {
    variant: ComponentProps<typeof Badge>["variant"];
    Icon: LucideIcon;
    className?: string;
  }
> = {
  success: { variant: "positive", Icon: CircleCheck },
  pending: {
    variant: "secondary",
    Icon: Clock,
    className: "bg-brand-secondary text-brand-secondary-foreground",
  },
  cancelled: {
    variant: "outline",
    Icon: Ban,
    className: "text-muted-foreground",
  },
  failed: { variant: "destructive", Icon: CircleAlert },
};

interface TransactionHistoryProps {
  currentUserId: string;
  data?: TransactionPage;
  isLoading: boolean;
  isFetching: boolean;
  error: Error | null;
  page: number;
  onPageChange: (newPage: number) => void;
  onRefresh: () => void;
  onAddCoins?: () => void;
  exportAction?: ReactNode;
}

export function TransactionHistory({
  currentUserId,
  data,
  isLoading,
  isFetching,
  error,
  page,
  onPageChange,
  onRefresh,
  onAddCoins,
  exportAction,
}: TransactionHistoryProps) {
  const fmt = useFormatters();
  const errorsT = useTranslations("errors");
  const t = useTranslations("candidate.billing.transactions");
  const describeT = useTranslations("candidate.billing.describe");
  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const id = useId();

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const pageSize = data?.page_size ?? 20;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const hasMultiplePages = total > pageSize;
  const busy = isLoading || isFetching;

  const rows = items
    .map((tx) => {
      const { kind, positive } = classifyTransaction(tx, currentUserId);
      return {
        tx,
        kind,
        positive,
        coinDelta: postedCoinDelta(tx, currentUserId),
      };
    })
    .filter(
      ({ kind, coinDelta }) =>
        activeTab === "all" ||
        kind === activeTab ||
        (activeTab === "in" && coinDelta > 0) ||
        (activeTab === "out" && coinDelta < 0),
    );

  const formatDate = (date?: string) =>
    !date || date.startsWith("0001-01-01")
      ? "—"
      : fmt.date(date, "transaction") || "—";

  return (
    <section aria-labelledby={`${id}-heading`} className="min-w-0 space-y-4">
      {/* The page heading already says "Transaction history"; this one only names the region. */}
      <h2 id={`${id}-heading`} className="sr-only">
        {t("title")}
      </h2>

      <SlidingTabs
        variant="line"
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as FilterTab)}
        actions={
          <>
            <div className="flex min-w-0 flex-wrap items-center gap-2 empty:hidden text-xs leading-relaxed text-muted-foreground">
              {hasMultiplePages && (
                <span className="tabular-nums">
                  {t("pageSummary", {
                    page,
                    pages: totalPages,
                    total: fmt.number(total),
                  })}
                </span>
              )}
              {hasMultiplePages && activeTab !== "all" && (
                <Badge
                  variant="secondary"
                  className="h-5 bg-brand-secondary px-2 text-xs font-medium text-brand-secondary-foreground"
                >
                  {t("currentPageOnly")}
                </Badge>
              )}
            </div>
            {exportAction}
            <Button
              type="button"
              variant="outline"
              onClick={onRefresh}
              disabled={busy}
              aria-busy={busy}
              aria-label={busy ? undefined : t("refreshAria")}
              className="h-11 min-w-28 gap-2 bg-card px-3"
            >
              {busy ? (
                <LiquidDots />
              ) : (
                <RefreshCw
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              )}
              <span>{busy ? t("refreshing") : t("refresh")}</span>
            </Button>
          </>
        }
        aria-label={t("filterLabel")}
        tabs={filters.map((tab) => ({ value: tab, label: t(`tabs.${tab}`) }))}
        listClassName="grid w-full grid-cols-6 items-stretch gap-1 sm:flex sm:w-auto sm:flex-wrap"
        triggerClassName="col-span-2 h-full min-h-11 justify-center px-2 py-1 text-center text-xs leading-tight whitespace-normal nth-[n+4]:col-span-3 sm:justify-start sm:px-3 sm:text-sm"
        panelClassName="rounded-xl focus-visible:ring-inset"
      >
        {isLoading ? (
          <TableSkeleton columns={3} label={t("tableLabel")} />
        ) : error ? (
          <ErrorState
            variant="inline"
            title={t("loadError")}
            description={apiErrorMessage(
              errorsT,
              error,
              t("loadErrorFallback"),
            )}
            onRetry={onRefresh}
            isRetrying={isFetching}
            retryLabel={t("retry")}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icons={[Receipt]}
            title={t("emptyTitle")}
            description={
              activeTab === "all"
                ? total === 0
                  ? t("emptyNone")
                  : t("emptyPage")
                : t(`emptyFiltered.${activeTab}`)
            }
            action={
              activeTab === "all" && total === 0 && onAddCoins
                ? {
                    label: t("emptyAddCoins"),
                    onClick: onAddCoins,
                    icon: Plus,
                  }
                : undefined
            }
          >
            {activeTab !== "all" && items.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-4 cursor-pointer"
                onClick={() => setActiveTab("all")}
              >
                {t("showAllOnPage")}
              </Button>
            )}
          </EmptyState>
        ) : (
          <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
            <Table aria-label={t("tableLabel")} className="table-fixed">
              <TableHeader className="bg-muted/40">
                <TableRow className="hover:bg-transparent">
                  <TableHead
                    scope="col"
                    className="px-3 text-xs text-muted-foreground sm:px-5 sm:text-sm"
                  >
                    {t("columns.transaction")}
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="w-[29%] px-1 text-xs whitespace-normal text-muted-foreground sm:w-36 sm:px-3 sm:text-sm"
                  >
                    {t("columns.status")}
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="w-[29%] px-3 text-right text-xs whitespace-normal text-muted-foreground sm:w-36 sm:px-5 sm:text-sm"
                  >
                    {t("columns.coins")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ tx, kind, positive, coinDelta }) => {
                  const described = describeTransaction(
                    tx.description,
                    describeT,
                    fmt,
                  );
                  const pending = tx.status === "pending";
                  const payos = tx.payos_order_code != null;
                  const coins = fmt.coinAmount(Math.abs(tx.amount));
                  const signedCoins = `${coinDelta > 0 ? "+" : "-"}${coins}`;
                  const direction = t(coinDelta > 0 ? "tabs.in" : "tabs.out");
                  const {
                    className: statusClass,
                    variant,
                    Icon: StatusIcon,
                  } = statusStyles[tx.status];
                  return (
                    <TableRow
                      key={tx.id}
                      className="border-border/75 hover:bg-muted/30"
                    >
                      <TableCell className="px-3 py-2.5 whitespace-normal sm:px-5">
                        <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                          <p className="font-medium">
                            {kind === "trade"
                              ? t(positive ? "tradeReceived" : "tradeSpent")
                              : tx.description
                                ? described.title
                                : kind === "topup"
                                  ? t("fallbackDeposit")
                                  : kind === "refund"
                                    ? t("fallbackRefund")
                                    : t("fallbackSpend")}
                          </p>
                          {kind === "trade" && (
                            <>
                              <Badge
                                variant="outline"
                                className="h-auto min-h-5 whitespace-normal"
                              >
                                {t("trade")}
                              </Badge>
                              {tx.description && (
                                <p className="text-xs text-muted-foreground">
                                  {described.title}
                                </p>
                              )}
                            </>
                          )}
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            <time dateTime={tx.created_at}>
                              {formatDate(tx.created_at)}
                            </time>
                            {described.detail && (
                              <span> · {described.detail}</span>
                            )}
                          </p>
                          {tx.payos_order_code != null && (
                            <p className="text-xs text-muted-foreground">
                              {t("order", { code: tx.payos_order_code })}
                            </p>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="px-1 whitespace-normal sm:px-3">
                        <Badge
                          variant={variant}
                          className={cn(
                            "h-auto min-h-6 max-w-full justify-start gap-1.5 px-1.5 leading-tight whitespace-normal sm:px-2",
                            statusClass,
                          )}
                        >
                          <StatusIcon
                            aria-hidden="true"
                            className="size-3 shrink-0"
                          />
                          {t(`status.${tx.status}`)}
                        </Badge>
                      </TableCell>
                      <TableCell
                        aria-label={
                          coinDelta !== 0
                            ? t("coinsAria", { coins: signedCoins, direction })
                            : pending
                              ? t(
                                  payos
                                    ? "coinsAriaWhenPaid"
                                    : "coinsAriaPending",
                                  { coins },
                                )
                              : undefined
                        }
                        className="px-3 text-right whitespace-normal tabular-nums [overflow-wrap:anywhere] sm:px-5"
                      >
                        {coinDelta !== 0 ? (
                          <div
                            className={
                              coinDelta > 0
                                ? "text-emerald-700 dark:text-emerald-300" // gate-ignore: coins in read as a gain (UI-RULES §1b)
                                : "text-rose-600 dark:text-rose-300" // gate-ignore: coins out read as a spend, distinct from coins in (UI-RULES §1b)
                            }
                          >
                            <div className="text-base font-semibold">
                              {signedCoins}
                            </div>
                            <div className="flex items-center justify-end gap-1 text-xs font-medium">
                              {coinDelta > 0 ? (
                                <ArrowDownLeft
                                  className="size-3 shrink-0"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ArrowUpRight
                                  className="size-3 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              {direction}
                            </div>
                          </div>
                        ) : pending ? (
                          <div className="text-muted-foreground">
                            <div className="font-medium">{coins}</div>
                            <div className="text-xs">
                              {t(payos ? "whenPaid" : "notPosted")}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {t(
                              payos && tx.status !== "success"
                                ? "noCoins"
                                : "noBalanceChange",
                            )}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </SlidingTabs>

      {!isLoading && !error && (
        <p role="status" className="text-xs text-muted-foreground tabular-nums">
          {t("showing", { shown: rows.length, total: items.length })}
        </p>
      )}
      {total > pageSize && !error && (
        <div className="border-t pt-4">
          <PanelPagination
            page={page}
            pageSize={pageSize}
            total={total}
            disabled={busy}
            label={t("pagesLabel")}
            onPageChange={onPageChange}
          />
        </div>
      )}
    </section>
  );
}
