import { formatNumber } from "@/lib/i18n/formatters";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowUpRight,
  Bell,
  BellRing,
  ChartNoAxesCombined,
  Gauge,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { SectionHeading } from "@/components/ui/section-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { Progress } from "@/components/ui/progress";
import { routes } from "@/config/routes";
import { aiCosts } from "../api/ai-costs";
import { durationLabel, utcDay } from "../lib/dates";
import {
  formatBreakdownKey,
  formatMeterLabel,
  formatProviderLabel,
} from "../lib/labels";
import type { Currency } from "../lib/money";
import type {
  CostFilter,
  Forecast,
  Quota,
  Summary,
} from "../schemas/ai-costs-schema";
import { Comparison, CostError, CostLoading, Money } from "./cost-ui";
import { SpendChart } from "./spend-chart";

const settingsHref = `${routes.admin.aiCosts}?tab=settings`;

type OverviewT = ReturnType<typeof useTranslations<"admin.aiCosts.overview">>;

export function forecastLabel(forecast: Forecast, t?: OverviewT) {
  switch (forecast.state) {
    case "reached":
      return t ? t("forecastReached") : "Threshold reached";
    case "no_spend_today":
      return forecast.at_least
        ? t
          ? t("forecastNoPricedToday")
          : "No priced spend today; time to threshold not estimated"
        : t
          ? t("forecastNoSpendToday")
          : "No spend today; time to threshold not estimated";
    case "not_this_month":
      return t
        ? t("forecastNotThisMonth")
        : "Not expected to reach it this month";
    case "missing_price":
      return t
        ? t("forecastMissingPrice")
        : "Not enough data: a price is missing";
    case "ok": {
      if (forecast.seconds_to_threshold === null)
        return t ? t("forecastNoThreshold") : "No threshold set";
      const time = durationLabel(forecast.seconds_to_threshold);
      return forecast.at_least
        ? t
          ? t("forecastAtMost", { time })
          : `At most ${time} to threshold`
        : t
          ? t("forecastAtPace", { time })
          : `${time} to threshold at today’s pace`;
    }
  }
}

function ForecastCard({
  currency,
  hasCalls,
}: {
  currency: Currency;
  hasCalls: boolean | undefined;
}) {
  const t = useTranslations("admin.aiCosts.overview");
  const query = useQuery(aiCosts.forecast());
  const forecast = query.data;
  const canProject = hasCalls && forecast?.state !== "missing_price";
  return (
    <Card className="min-w-0 gap-2">
      <CardHeader className="pb-0">
        <SectionHeading
          icon={Activity}
          title={t("forecastTitle")}
          hint={t("forecastHint")}
        />
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-2">
        {query.isPending && (
          <CostLoading label={t("loadingForecast")} className="h-16" />
        )}
        {query.isError && (
          <CostError
            title={t("forecastLoadError")}
            retry={() => void query.refetch()}
          />
        )}
        {forecast && (
          <>
            <div className="text-lg font-semibold tracking-tight sm:text-2xl">
              {canProject && forecast.month_end_usd !== null ? (
                <Money
                  usd={forecast.month_end_usd}
                  vnd={forecast.month_end_vnd}
                  currency={currency}
                  both
                />
              ) : (
                t("forecastUnavailable")
              )}
            </div>
            {canProject && (
              <p className="text-xs text-muted-foreground">
                <Money
                  usd={forecast.daily_rate_usd}
                  vnd={forecast.daily_rate_vnd}
                  currency={currency}
                  both
                />{" "}
                {t("perDay")} · {forecastLabel(forecast, t)}
              </p>
            )}
            {!canProject && (
              <p className="text-xs font-medium text-muted-foreground">
                {forecastLabel(forecast, t)}
              </p>
            )}
            {forecast.state === "missing_price" && (
              <Link
                href={settingsHref + "#prices"}
                className="inline-flex min-h-9 items-center rounded-sm text-xs underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t("addPrice")}
              </Link>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ThresholdCard({ currency }: { currency: Currency }) {
  const t = useTranslations("admin.aiCosts.overview");
  const query = useQuery(aiCosts.threshold());
  const forecast = useQuery(aiCosts.forecast());
  const data = query.data;
  const percent = data?.usd
    ? (Number(data.month_total_usd) / Number(data.usd)) * 100
    : 0;
  return (
    <Card className="min-w-0 gap-2">
      <CardHeader className="pb-0">
        <SectionHeading icon={Bell} title={t("thresholdTitle")} />
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-2">
        {query.isPending && (
          <CostLoading label={t("loadingThreshold")} className="h-16" />
        )}
        {query.isError && (
          <CostError
            title={t("thresholdLoadError")}
            retry={() => void query.refetch()}
          />
        )}
        {data?.usd && (
          <>
            <div className="text-lg font-semibold tracking-tight sm:text-2xl">
              <Money usd={data.usd} vnd={data.vnd} currency={currency} both />
            </div>
            <Progress
              aria-label={t("thresholdProgressAria")}
              value={Math.min(100, percent)}
              className="h-1.5"
              indicatorClassName={
                data.reached
                  ? "bg-destructive"
                  : forecast.data?.seconds_to_threshold != null
                    ? "bg-chart-3"
                    : undefined
              }
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              {data.reached ? (
                <Badge
                  variant="outline"
                  className="w-fit gap-1 border-transparent bg-destructive/15 font-medium text-destructive"
                >
                  <BellRing className="size-3" aria-hidden />
                  {t("thresholdReached")}
                </Badge>
              ) : (
                <span className="text-xs font-medium text-muted-foreground">
                  {forecast.data?.seconds_to_threshold != null
                    ? t("expectedToReach")
                    : t("belowThreshold")}
                </span>
              )}
              <Link
                href={settingsHref + "#threshold"}
                className="inline-flex items-center gap-1 rounded-sm text-xs font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t("editThreshold")}{" "}
                <ArrowUpRight className="size-3.5" aria-hidden />
              </Link>
            </div>
          </>
        )}
        {data && !data.usd && (
          <div className="flex items-center justify-between gap-2">
            <p className="text-lg font-semibold tracking-tight">
              {t("alertsOff")}
            </p>
            <Link
              href={settingsHref + "#threshold"}
              className="inline-flex items-center gap-1 rounded-sm text-xs font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("editThreshold")}{" "}
              <ArrowUpRight className="size-3.5" aria-hidden />
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function quotaLabel(quota: Quota, t?: OverviewT) {
  const used = Number(quota.used);
  const limit = Number(quota.limit);
  if (quota.meter.endsWith("_seconds")) {
    const usedText = (used / 3600).toFixed(1);
    const limitText = formatNumber(limit / 3600, "en", {
      maximumFractionDigits: 3,
    });
    return t
      ? t("quotaHours", { used: usedText, limit: limitText })
      : `${usedText} / ${limitText} hours`;
  }
  const usedText = formatNumber(used, "en");
  const limitText = formatNumber(limit, "en");
  if (quota.meter === "characters") {
    return t
      ? t("quotaCharacters", { used: usedText, limit: limitText })
      : `${usedText} / ${limitText} characters`;
  }
  return t
    ? t("quotaTokens", { used: usedText, limit: limitText })
    : `${usedText} / ${limitText} tokens`;
}

function QuotaBars() {
  const t = useTranslations("admin.aiCosts.overview");
  const query = useQuery(aiCosts.quotas());
  return (
    <Card className="min-w-0 gap-4">
      <CardHeader>
        <SectionHeading
          icon={Gauge}
          title={t("quotasTitle")}
          hint={t("quotasHint")}
        />
      </CardHeader>
      <CardContent>
        {query.isPending && <CostLoading label={t("loadingQuotas")} />}
        {query.isError && (
          <CostError
            title={t("quotasLoadError")}
            retry={() => void query.refetch()}
          />
        )}
        {query.data?.length === 0 && (
          <EmptyState
            variant="plain"
            className="min-h-32 p-4 sm:p-6"
            title={t("quotasEmptyTitle")}
            description={t("quotasEmptyDescription")}
            action={{
              label: t("configureAllowances"),
              href: settingsHref + "#quotas",
              variant: "outline",
            }}
          />
        )}
        <ul className="space-y-4">
          {query.data?.map((quota) => {
            const name = `${formatProviderLabel(quota.provider)} · ${formatMeterLabel(quota.meter)}`;
            return (
              <li
                key={`${quota.provider}/${quota.meter}/${quota.period}`}
                className="space-y-2"
              >
                <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
                  <span className="font-medium">{name}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {quotaLabel(quota, t)}
                  </span>
                </div>
                <Progress
                  aria-label={t("quotaAllowanceAria", {
                    name,
                    period: quota.period,
                  })}
                  aria-valuetext={quotaLabel(quota, t)}
                  value={Math.min(
                    100,
                    (Number(quota.used) / Number(quota.limit)) * 100,
                  )}
                />
                <p className="text-xs text-muted-foreground">
                  {t("quotaPerPeriod", {
                    period: quota.period,
                    date: utcDay(quota.period_start),
                  })}
                </p>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

export function Overview({
  summary,
  filter,
  currency,
}: {
  summary: Summary | undefined;
  filter: CostFilter;
  currency: Currency;
}) {
  const t = useTranslations("admin.aiCosts.overview");
  const calls = summary?.counts;
  const allIncomplete =
    calls &&
    calls.pending + calls.unknown + calls.missing_usage + calls.unpriced >=
      calls.calls;
  return (
    <div className="grid min-w-0 gap-4 sm:gap-5">
      <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Card className="min-w-0 gap-2 sm:col-span-2 xl:col-span-1">
          <CardHeader className="pb-0">
            <SectionHeading
              icon={Wallet}
              title={t("recordedSpend")}
              hint={t("recordedSpendHint")}
            />
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-2">
            {summary ? (
              <>
                <div className="text-lg font-semibold tracking-tight sm:text-2xl">
                  {calls?.calls && !allIncomplete ? (
                    <Money
                      usd={summary.total_usd}
                      vnd={summary.total_vnd}
                      currency={currency}
                      both
                    />
                  ) : (
                    t("noPricedSpend")
                  )}
                </div>
                <Comparison summary={summary} />
                {summary.top_driver && (
                  <p className="text-xs text-muted-foreground">
                    {t("topDriver")}{" "}
                    <Link
                      href={`${routes.admin.aiCosts}?tab=analysis&task=${encodeURIComponent(summary.top_driver.key)}`}
                      className="inline-flex items-center gap-0.5 rounded-sm font-medium break-all text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {formatBreakdownKey(
                        summary.top_driver.kind,
                        summary.top_driver.key,
                      )}
                      <ArrowUpRight className="size-3 shrink-0" aria-hidden />
                    </Link>{" "}
                    (+
                    <Money usd={summary.top_driver.delta_usd} />)
                  </p>
                )}
              </>
            ) : (
              <CostLoading label={t("loadingTotal")} className="h-16" />
            )}
          </CardContent>
        </Card>
        <ForecastCard
          currency={currency}
          hasCalls={calls ? calls.calls > 0 : undefined}
        />
        <ThresholdCard currency={currency} />
      </div>
      {summary && (
        <>
          {calls?.calls ? (
            <SpendChart summary={summary} filter={filter} currency={currency} />
          ) : (
            <EmptyState
              icons={[ChartNoAxesCombined]}
              className="min-h-44"
              title={t("noCallsTitle")}
              description={t("noCallsDescription")}
              action={{
                label: t("reviewMeterPrices"),
                href: settingsHref + "#prices",
                variant: "outline",
              }}
            />
          )}
        </>
      )}
      <QuotaBars />
    </div>
  );
}
