import { formatNumber } from "@/lib/i18n/formatters";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ChartColumn } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { SectionHeading } from "@/components/ui/section-heading";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Button } from "@/components/ui/button";
import { aiCosts } from "../api/ai-costs";
import { dateTick, utcDay } from "../lib/dates";
import type { Currency } from "../lib/money";
import type {
  BucketSize,
  CostFilter,
  Summary,
} from "../schemas/ai-costs-schema";
import { CostError, CostLoading, CostTable, Money } from "./cost-ui";

const axisTick = { fill: "var(--muted-foreground)" };

export function SpendChart({
  filter,
  summary,
  currency,
  onPeriod,
}: {
  filter?: CostFilter;
  summary: Summary;
  currency: Currency;
  onPeriod?: (start: string, size: BucketSize) => void;
}) {
  const t = useTranslations("admin.aiCosts.spendChart");
  const config = {
    spend: { label: t("recordedSpend"), color: "var(--rolecue-brand-blue)" },
  } satisfies ChartConfig;
  const [bucket, setBucket] = useState<BucketSize>(() =>
    Date.parse(summary.to) - Date.parse(summary.from) > 45 * 86_400_000
      ? "week"
      : "day",
  );
  const [showData, setShowData] = useState(false);
  const query = useQuery(aiCosts.series(filter, bucket));
  const buckets = query.data?.buckets ?? [];
  const chartCurrency =
    currency === "vnd" && buckets.every((row) => row.total_vnd !== null)
      ? "vnd"
      : "usd";
  const rows = buckets.map((row) => ({
    ...row,
    tick: dateTick(row.start),
    spend: Number(chartCurrency === "vnd" ? row.total_vnd : row.total_usd),
  }));
  const label =
    bucket === "day"
      ? t("labelByDay", { currency: chartCurrency.toUpperCase() })
      : t("labelByWeek", { currency: chartCurrency.toUpperCase() });

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <SectionHeading
          icon={ChartColumn}
          title={t("title")}
          hint={label}
          hintLabel={t("hintLabel")}
        />
        <div
          role="group"
          aria-label={t("intervalAria")}
          className="flex rounded-lg bg-muted p-1"
        >
          {(["day", "week"] as const).map((value) => (
            <Button
              key={value}
              variant={bucket === value ? "outline" : "ghost"}
              className="min-h-11 motion-reduce:transition-none"
              aria-pressed={bucket === value}
              onClick={() => setBucket(value)}
            >
              {value === "day" ? t("daily") : t("weekly")}
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isPending && (
          <CostLoading label={t("loading")} className="h-60" />
        )}
        {query.isError && (
          <CostError
            title={t("loadError")}
            retry={() => void query.refetch()}
          />
        )}
        {query.data && (
          <>
            {currency !== chartCurrency && (
              <p className="text-xs text-muted-foreground">
                {t("missingFxNotice")}
              </p>
            )}
            {rows.every((row) => row.spend === 0) ? (
              <p className="flex h-40 items-center justify-center rounded-lg border border-dashed px-4 text-center text-sm text-muted-foreground">
                {t("empty")}
              </p>
            ) : (
              <ChartContainer
                config={config}
                className="aspect-auto h-60 w-full"
                aria-label={label}
              >
                <BarChart
                  data={rows}
                  barCategoryGap="20%"
                  accessibilityLayer={false}
                >
                  <CartesianGrid vertical={false} />
                  <XAxis
                    tick={axisTick}
                    dataKey="tick"
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                    interval={Math.max(0, Math.ceil(rows.length / 6) - 1)}
                  />
                  <YAxis
                    tick={axisTick}
                    tickLine={false}
                    axisLine={false}
                    width={56}
                    tickFormatter={(value: number) =>
                      `${chartCurrency === "vnd" ? "₫" : "$"}${formatNumber(value, "en", { notation: "compact", maximumSignificantDigits: 3 })}`
                    }
                  />
                  <ChartTooltip
                    cursor={{ fill: "var(--muted)", opacity: 0.6 }}
                    content={
                      <ChartTooltipContent
                        hideIndicator
                        formatter={(_value, _name, item) => {
                          const row = rows.find(
                            (entry) => entry.start === item.payload?.start,
                          );
                          return (
                            row && (
                              <Money
                                usd={row.total_usd}
                                vnd={row.total_vnd}
                                currency={chartCurrency}
                              />
                            )
                          );
                        }}
                      />
                    }
                  />
                  <Bar
                    dataKey="spend"
                    fill="var(--color-spend)"
                    radius={[2, 2, 0, 0]}
                    isAnimationActive={false}
                    className={onPeriod ? "cursor-pointer" : undefined}
                    onClick={
                      onPeriod
                        ? (_entry, index) => {
                            const row = rows[index];
                            if (row) onPeriod(row.start, bucket);
                          }
                        : undefined
                    }
                  />
                </BarChart>
              </ChartContainer>
            )}
            {buckets.length > 0 && (
              <>
                <Button
                  variant="ghost"
                  className="min-h-11"
                  aria-expanded={showData}
                  onClick={() => setShowData(!showData)}
                >
                  {showData ? t("hideData") : t("viewData")}
                </Button>
                {showData && (
                  <CostTable
                    label={label}
                    headers={[t("periodStartHeader"), t("recordedSpend")]}
                    rows={buckets.map((row) => ({
                      key: row.start,
                      cells: [
                        onPeriod ? (
                          <Button
                            variant="link"
                            className="min-h-11 px-0"
                            onClick={() => onPeriod(row.start, bucket)}
                          >
                            {utcDay(row.start)}
                          </Button>
                        ) : (
                          utcDay(row.start)
                        ),
                        <Money
                          key="amount"
                          usd={row.total_usd}
                          vnd={row.total_vnd}
                          currency={chartCurrency}
                        />,
                      ],
                    }))}
                  />
                )}
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
