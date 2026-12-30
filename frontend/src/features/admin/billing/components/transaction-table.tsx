"use client";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { TableSkeleton } from "@/components/ui/skeleton-presets";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  XCircle,
} from "lucide-react";
import { routes } from "@/config/routes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { Formatters } from "@/lib/i18n/formatters";
import {
  describeTransaction,
  type DescribeTranslator,
} from "@/features/billing/lib/describe-transaction";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { adminBillingKeys, getBillingTransactionByID } from "../api/billing";
import { formatCoins, formatDateTime, formatUSD } from "../lib/format";
import type { AdminTransactionItem } from "../schemas/billing-schema";

type TransactionTableProps = {
  items: AdminTransactionItem[];
  total: number;
  page: number;
  pageSize: number;
  isLoading: boolean;
  sortBy: string;
  sortOrder: "asc" | "desc";
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
  onSortChange: (col: string) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
};

// Status is the only coloured mark in a row: semantic token tint + icon + label.
const statusStyles: Record<string, string> = {
  success:
    "bg-[var(--rolecue-status-on-bg)] text-[var(--rolecue-status-on-ink)]",
  pending: "bg-tone-sun-soft text-tone-sun",
  failed: "bg-destructive/10 text-destructive",
  cancelled: "bg-muted text-muted-foreground",
};

const statusIcons = {
  success: CheckCircle2,
  pending: Clock,
  failed: XCircle,
  cancelled: Ban,
} as const;

const transactionTypes = [
  "topup",
  "spend",
  "refund",
  "adjustment",
  "trade",
] as const;
type KnownTransactionType = (typeof transactionTypes)[number];

function isKnownType(type: string): type is KnownTransactionType {
  return transactionTypes.some((known) => known === type);
}

function StatusPill({ tx }: { tx: AdminTransactionItem }) {
  const t = useTranslations("admin.billing.transactions.table.status");
  // Coin rows are always settled; only PayOS payments can wait, fail or be cancelled.
  const label = tx.type === "topup" ? t(tx.status) : t("settled");
  const Icon =
    statusIcons[tx.status as keyof typeof statusIcons] ?? statusIcons.cancelled;
  return (
    <Badge
      variant="outline"
      className={cn(
        "inline-flex flex-none items-center gap-1 border-transparent text-xs font-medium whitespace-nowrap",
        statusStyles[tx.status] ?? statusStyles.cancelled,
      )}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      {label}
    </Badge>
  );
}

function rowTitle(
  tx: AdminTransactionItem,
  t: DescribeTranslator,
  fmt: Formatters,
) {
  const described = describeTransaction(tx.description, t, fmt);
  if (described.kind === "other" && tx.package_or_feature) {
    return { ...described, title: tx.package_or_feature };
  }
  return described;
}

function Amount({ tx }: { tx: AdminTransactionItem }) {
  const t = useTranslations("admin.billing.transactions.table");
  const fmt = useFormatters();
  if (tx.type === "topup") {
    const paid = tx.status === "success";
    return (
      <>
        <span
          className={cn(
            "block font-medium",
            paid ? "text-foreground" : "text-muted-foreground line-through",
          )}
        >
          {formatUSD(tx.paid_usd_cents)}
        </span>
        <span className="block text-xs text-muted-foreground">
          {paid ? `+${formatCoins(tx.coin_amount, fmt)}` : t("noCoinsAdded")}
        </span>
      </>
    );
  }
  return (
    <span
      className={cn(
        "block font-semibold",
        tx.coin_amount > 0
          ? "text-emerald-600 dark:text-emerald-400"
          : "text-foreground",
      )}
    >
      {tx.coin_amount > 0 ? "+" : ""}
      {formatCoins(tx.coin_amount, fmt)}
    </span>
  );
}

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right break-words text-foreground">
        {children}
      </dd>
    </div>
  );
}

export function TransactionTable({
  items,
  total,
  page,
  pageSize,
  isLoading,
  sortBy,
  sortOrder,
  hasActiveFilters = false,
  onResetFilters,
  onSortChange,
  onPageChange,
  onPageSizeChange,
}: TransactionTableProps) {
  const t = useTranslations("admin.billing.transactions.table");
  const detailT = useTranslations("admin.billing.transactions.detail");
  const tCommon = useTranslations("common");
  const describeT = useTranslations("candidate.billing.describe");
  const fmt = useFormatters();
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [selectedTx, setSelectedTx] = useState<AdminTransactionItem | null>(
    null,
  );

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  // Fetch the authoritative detail via GET /admin/billing/transactions/:id when the drawer opens.
  const detailQuery = useQuery({
    queryKey: adminBillingKeys.transactionDetail(selectedTx?.id ?? ""),
    queryFn: ({ signal }) => getBillingTransactionByID(selectedTx!.id, signal),
    enabled: Boolean(selectedTx?.id),
    staleTime: 30_000,
  });

  const activeDetail = detailQuery.data ?? selectedTx;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const copyId = (id: string) => {
    void navigator.clipboard?.writeText(id);
    setCopied(true);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 1500);
  };

  const ariaSort = (col: string): "ascending" | "descending" | "none" =>
    sortBy !== col ? "none" : sortOrder === "asc" ? "ascending" : "descending";

  // A sort glyph on the active column only.
  const sortHeader = (col: string, label: string, align?: "right") => (
    <button
      type="button"
      onClick={() => onSortChange(col)}
      className={cn(
        "inline-flex cursor-pointer items-center gap-1 rounded-sm font-normal text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        align === "right" && "ml-auto",
      )}
    >
      {label}
      {sortBy === col &&
        (sortOrder === "asc" ? (
          <ArrowUp className="size-3.5" aria-hidden />
        ) : (
          <ArrowDown className="size-3.5" aria-hidden />
        ))}
    </button>
  );

  if (isLoading) {
    return <TableSkeleton columns={6} />;
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-card">
      <div className="overflow-x-auto">
        <Table className="min-w-[860px]">
          <TableHeader className="bg-muted/40">
            <TableRow className="border-b border-border/80 hover:bg-transparent">
              <TableHead className="w-[128px] py-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                {t("columns.id")}
              </TableHead>
              <TableHead
                className="w-[165px] py-3 text-[11px] font-semibold tracking-wider uppercase"
                aria-sort={ariaSort("created_at")}
              >
                {sortHeader("created_at", t("columns.date"))}
              </TableHead>
              <TableHead className="w-[220px] py-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                {t("columns.user")}
              </TableHead>
              <TableHead className="py-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                {t("columns.transaction")}
              </TableHead>
              <TableHead
                className="w-[150px] py-3 text-right text-[11px] font-semibold tracking-wider uppercase"
                aria-sort={ariaSort("amount")}
              >
                <span className="flex justify-end">
                  {sortHeader("amount", t("columns.amount"), "right")}
                </span>
              </TableHead>
              <TableHead
                className="w-[140px] py-3 text-[11px] font-semibold tracking-wider uppercase"
                aria-sort={ariaSort("status")}
              >
                {sortHeader("status", t("columns.status"))}
              </TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {items.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="h-32 text-center text-sm text-muted-foreground"
                >
                  <EmptyState
                    variant="plain"
                    title={t("empty")}
                    description={hasActiveFilters ? t("emptyHint") : ""}
                    onResetFilters={
                      hasActiveFilters ? onResetFilters : undefined
                    }
                  />
                </TableCell>
              </TableRow>
            ) : (
              items.map((tx) => {
                const title = rowTitle(tx, describeT, fmt);
                const userHref = tx.user_id
                  ? `${routes.admin.users}/${encodeURIComponent(tx.user_id)}`
                  : `${routes.admin.users}?search=${encodeURIComponent(tx.user_email || tx.user_name)}`;
                return (
                  <TableRow
                    key={tx.id}
                    onClick={() => setSelectedTx(tx)}
                    className="cursor-pointer transition-colors hover:bg-muted/40"
                  >
                    <TableCell className="py-3.5 align-top whitespace-nowrap">
                      <span
                        title={tx.id}
                        className="inline-flex items-center rounded-md border border-border/70 bg-muted/50 px-2 py-0.5 font-mono text-xs text-muted-foreground"
                      >
                        {tx.id.slice(0, 8)}
                      </span>
                    </TableCell>

                    <TableCell className="py-3.5 align-top text-sm whitespace-nowrap text-foreground tabular-nums">
                      <time dateTime={tx.created_at || undefined}>
                        {formatDateTime(tx.created_at, fmt.locale)}
                      </time>
                    </TableCell>

                    <TableCell className="max-w-[220px] py-3.5 align-top">
                      {tx.user_name || tx.user_email ? (
                        <>
                          <Link
                            href={userHref}
                            onClick={(e) => e.stopPropagation()}
                            className="block truncate rounded-sm text-sm font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {tx.user_name || t("unnamedUser")}
                          </Link>
                          {tx.user_email && (
                            <span className="block truncate text-xs text-muted-foreground">
                              {tx.user_email}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-sm text-muted-foreground">
                          {tx.user_id ? t("unknownUser") : t("system")}
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="py-3.5 align-top whitespace-normal">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedTx(tx);
                        }}
                        aria-label={t("viewDetails", {
                          title: title.title,
                          date: formatDateTime(tx.created_at, fmt.locale),
                        })}
                        className="block cursor-pointer rounded-sm text-left text-sm font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {title.title}
                      </button>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {[
                          isKnownType(tx.type)
                            ? t(`types.${tx.type}`)
                            : tx.type,
                          title.kind !== "topup" && title.detail,
                          tx.payos_order_code != null &&
                            t("order", { code: tx.payos_order_code }),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </TableCell>

                    <TableCell className="py-3.5 text-right align-top text-sm tabular-nums">
                      <Amount tx={tx} />
                    </TableCell>

                    <TableCell className="align-top">
                      <StatusPill tx={tx} />
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>
            {items.length > 0
              ? t("results", {
                  start: (page - 1) * pageSize + 1,
                  end: (page - 1) * pageSize + items.length,
                  total,
                })
              : t("resultsNone", { total })}
          </span>
          <span aria-hidden>·</span>
          <span>{t("rows")}</span>
          <Select
            value={String(pageSize)}
            onValueChange={(v) => onPageSizeChange(Number(v))}
          >
            <SelectTrigger
              className="h-7 w-[72px] text-xs"
              aria-label={t("rowsPerPage")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="20">20</SelectItem>
              <SelectItem value="50">50</SelectItem>
              <SelectItem value="100">100</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {t("page", { page, totalPages })}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            className="h-7 px-2 text-xs"
          >
            <ChevronLeft className="size-3.5" aria-hidden />
            {tCommon("actions.previous")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            className="h-7 px-2 text-xs"
          >
            {tCommon("actions.next")}
            <ChevronRight className="size-3.5" aria-hidden />
          </Button>
        </div>
      </div>

      <Sheet
        open={Boolean(selectedTx)}
        onOpenChange={(open) => {
          if (!open) setSelectedTx(null);
        }}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>{detailT("title")}</SheetTitle>
            <SheetDescription>{detailT("description")}</SheetDescription>
          </SheetHeader>

          {activeDetail && (
            <div className="space-y-6 px-4 pb-6 text-sm">
              {detailQuery.isError && (
                <ErrorState
                  variant="compact"
                  title={detailT("loadErrorTitle")}
                  description={detailT("loadErrorHint")}
                  onRetry={() => void detailQuery.refetch()}
                  isRetrying={detailQuery.isFetching}
                  retryLabel={tCommon("actions.retry")}
                />
              )}
              <div className="space-y-1">
                <p className="text-base font-semibold text-foreground">
                  {rowTitle(activeDetail, describeT, fmt).title}
                </p>
                <div className="flex items-center gap-2">
                  <StatusPill tx={activeDetail} />
                  <span className="text-xs text-muted-foreground">
                    {isKnownType(activeDetail.type)
                      ? t(`types.${activeDetail.type}`)
                      : activeDetail.type}
                  </span>
                </div>
              </div>

              <dl className="space-y-2.5">
                <DetailRow label={detailT("createdAt")}>
                  <time
                    dateTime={activeDetail.created_at || undefined}
                    className="tabular-nums"
                  >
                    {formatDateTime(activeDetail.created_at, fmt.locale)}
                  </time>
                </DetailRow>
                <DetailRow label={detailT("paid")}>
                  {activeDetail.type === "topup"
                    ? formatUSD(activeDetail.paid_usd_cents)
                    : "—"}
                </DetailRow>
                <DetailRow label={detailT("coins")}>
                  {activeDetail.coin_amount > 0 ? "+" : ""}
                  {formatCoins(activeDetail.coin_amount, fmt)}
                </DetailRow>
                <DetailRow label={detailT("user")}>
                  {activeDetail.user_name || "—"}
                  {activeDetail.user_email && (
                    <span className="block text-xs text-muted-foreground">
                      {activeDetail.user_email}
                    </span>
                  )}
                </DetailRow>
              </dl>

              <dl className="space-y-2.5 border-t border-border/60 pt-4">
                <DetailRow label={detailT("id")}>
                  <span className="inline-flex items-center gap-1.5">
                    <code className="font-mono text-xs">{activeDetail.id}</code>
                    <button
                      type="button"
                      onClick={() => copyId(activeDetail.id)}
                      aria-label={detailT("copyId")}
                      className="cursor-pointer rounded p-1 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {copied ? (
                        <Check className="size-3.5" aria-hidden />
                      ) : (
                        <Copy className="size-3.5" aria-hidden />
                      )}
                    </button>
                  </span>
                </DetailRow>
                <DetailRow label={detailT("payosOrder")}>
                  {activeDetail.payos_order_code != null
                    ? `#${activeDetail.payos_order_code}`
                    : "—"}
                </DetailRow>
                <DetailRow label={detailT("from")}>
                  <code className="font-mono text-xs">
                    {activeDetail.from || "—"}
                  </code>
                </DetailRow>
                <DetailRow label={detailT("to")}>
                  <code className="font-mono text-xs">
                    {activeDetail.to || "—"}
                  </code>
                </DetailRow>
                <DetailRow label={detailT("ledgerText")}>
                  <span className="text-xs">
                    {activeDetail.description || "—"}
                  </span>
                </DetailRow>
              </dl>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
