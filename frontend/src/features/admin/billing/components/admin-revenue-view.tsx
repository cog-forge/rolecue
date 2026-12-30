"use client";
import { ErrorState } from "@/components/ui/error-state";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { thisMonth, type DateRange } from "@/lib/date-range";
import { adminBillingKeys, getRevenueReport } from "../api/billing";
import { formatWindowRange } from "../lib/compare";
import type { DatesTranslator } from "../lib/dates";
import { encodeCSVRow } from "../lib/format";
import { buildTrendRows } from "../lib/revenue-chart";
import {
  revenueCompareSchema,
  type RevenueCompare,
  type RevenueReport,
} from "../schemas/billing-schema";
import { CoinFlow } from "./coin-flow";
import { RevenueKpis } from "./revenue-kpis";
import { RevenueMix } from "./revenue-mix";
import { RevenueTrendChart } from "./revenue-trend-chart";
import { PageHeader } from "@/components/layout/page-header";

const compareOptions: readonly RevenueCompare[] = [
  "previous_year",
  "previous_period",
];

type CsvTranslator = ReturnType<
  typeof useTranslations<"admin.billing.revenue.csv">
>;

const usdDollars = (cents: number) => (cents / 100).toFixed(2);

function downloadReport(
  report: RevenueReport,
  range: string,
  comparisonRange: string,
  suffix: string,
  t: CsvTranslator,
  datesT: DatesTranslator,
) {
  const metric = (label: string, key: keyof RevenueReport["current"]) => [
    label,
    report.current[key],
    report.comparison[key],
  ];
  const moneyMetric = (
    label: string,
    key: "revenue_usd_cents" | "average_order_usd_cents",
  ) => [
    label,
    usdDollars(report.current[key]),
    usdDollars(report.comparison[key]),
  ];
  const rows: (string | number)[][] = [
    [t("period"), range, comparisonRange],
    [t("metric"), t("thisPeriod"), t("comparison")],
    moneyMetric(t("revenueUsdCents"), "revenue_usd_cents"),
    metric(t("paidTopups"), "successful_topups"),
    metric(t("payosAttempts"), "topup_attempts"),
    metric(t("paymentSuccess"), "payment_success_rate"),
    metric(t("payingUsers"), "paying_users"),
    metric(t("newPayers"), "new_payers"),
    moneyMetric(t("averageOrderUsdCents"), "average_order_usd_cents"),
    metric(t("coinsSold"), "coins_sold"),
    metric(t("coinsSpent"), "coins_spent"),
    metric(t("coinsRefunded"), "coins_refunded"),
    [],
    [
      t("bucket"),
      t("revenueUsdCents"),
      t("comparisonBucket"),
      t("comparisonRevenueUsdCents"),
    ],
    ...buildTrendRows(report, datesT).map((row) => [
      row.label,
      usdDollars(row.current),
      row.comparisonLabel,
      usdDollars(row.comparison),
    ]),
    [],
    [
      t("coinPack"),
      t("revenueUsdCents"),
      t("comparisonRevenueUsdCents"),
      t("paidTopups"),
    ],
    ...report.by_package.map((item) => [
      item.key,
      usdDollars(item.revenue_usd_cents),
      usdDollars(item.comparison_revenue_usd_cents),
      item.topups,
    ]),
  ];
  const blob = new Blob([rows.map((row) => encodeCSVRow(row)).join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `rolecue-revenue${suffix}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function LoadingReport() {
  return (
    <div className="space-y-4" aria-hidden>
      <Skeleton className="h-36 w-full rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-80 rounded-xl lg:col-span-2" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  );
}

function toVietnamStartOfDay(isoDate: string): string {
  return `${isoDate}T00:00:00+07:00`;
}

function toVietnamNextDay(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const yy = next.getUTCFullYear();
  const mm = String(next.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(next.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}T00:00:00+07:00`;
}

export function AdminRevenueView() {
  const t = useTranslations("admin.billing.revenue");
  const tCommon = useTranslations("common");
  const csvT = useTranslations("admin.billing.revenue.csv");
  const datesT = useTranslations("admin.billing.dates");
  const timeWindowT = useTranslations("admin.billing.timeWindow");
  const [dateRange, setDateRange] = useState<DateRange>(() => thisMonth());
  const [compare, setCompare] = useState<RevenueCompare>("previous_year");
  const rawFrom = dateRange.from ?? "";
  const rawTo = dateRange.to ?? rawFrom;
  const dateFrom = rawFrom ? toVietnamStartOfDay(rawFrom) : "";
  const dateTo = rawTo ? toVietnamNextDay(rawTo) : "";
  const query = {
    dateFrom,
    dateTo,
    compare,
  };

  const reportQuery = useQuery({
    queryKey: adminBillingKeys.revenueReport(query),
    queryFn: ({ signal }) => getRevenueReport(query, signal),
    enabled: Boolean(dateFrom && dateTo),
    placeholderData: keepPreviousData,
  });
  const report = reportQuery.data;
  const range = report
    ? formatWindowRange(report.window.from, report.window.to, datesT)
    : "";
  const comparisonRange = report
    ? formatWindowRange(
        report.comparison_window.from,
        report.comparison_window.to,
        datesT,
      )
    : "";
  const fileSuffix = rawFrom && rawTo ? `-${rawFrom}-to-${rawTo}` : "";

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          <div className="grid grid-cols-1 items-center gap-2 sm:flex sm:flex-wrap">
            <DateRangePicker
              label={timeWindowT("label")}
              value={dateRange}
              onChange={(next) => {
                if (next.from && next.to) setDateRange(next);
              }}
              allowAll={false}
              className="h-9 rounded-full text-xs"
            />
            <Select
              value={compare}
              onValueChange={(value) =>
                setCompare(
                  revenueCompareSchema.catch("previous_year").parse(value),
                )
              }
            >
              <SelectTrigger
                className="h-9 w-full text-xs sm:w-[190px]"
                aria-label={t("compareLabel")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {compareOptions.map((option) => (
                  <SelectItem key={option} value={option}>
                    {t(`compareOptions.${option}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="default"
              className="h-9 gap-1.5 text-xs"
              disabled={!report}
              onClick={() =>
                report &&
                downloadReport(
                  report,
                  range,
                  comparisonRange,
                  fileSuffix,
                  csvT,
                  datesT,
                )
              }
            >
              <Download className="size-3.5" aria-hidden />
              {t("export")}
            </Button>
          </div>
        }
      />

      {reportQuery.isError ? (
        <ErrorState
          title={t("loadError.title")}
          description={t("loadError.hint")}
          onRetry={() => void reportQuery.refetch()}
          retryLabel={tCommon("actions.retry")}
        />
      ) : !report ? (
        <LoadingReport />
      ) : (
        <div className="space-y-4">
          <RevenueKpis report={report} />
          <div className="grid gap-4 lg:grid-cols-3">
            <RevenueTrendChart
              report={report}
              range={range}
              comparisonRange={comparisonRange}
            />
            <RevenueMix
              byRole={report.by_role}
              byPackage={report.by_package}
              total={report.current.revenue_usd_cents}
            />
          </div>
          <CoinFlow report={report} />
        </div>
      )}
    </div>
  );
}
