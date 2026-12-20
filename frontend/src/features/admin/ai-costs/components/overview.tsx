import { formatNumber } from "@/lib/i18n/formatters";
import Link from "next/link";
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
import { durationLabel, utcDay, utcTime } from "../lib/dates";
import type { Currency } from "../lib/money";
import type {
  CostFilter,
  Forecast,
  Quota,
  Summary,
} from "../schemas/ai-costs-schema";
import {
  Comparison,
  CostError,
  CostLoading,
  DataStatus,
  FxNote,
  Money,
} from "./cost-ui";
import { SpendChart } from "./spend-chart";

const settingsHref = `${routes.admin.aiCosts}?tab=settings`;

export function forecastLabel(forecast: Forecast) {
  switch (forecast.state) {
    case "reached":
      return "Threshold reached";
    case "no_spend_today":
      return forecast.at_least
        ? "No priced spend today; time to threshold not estimated"
        : "No spend today; time to threshold not estimated";
    case "not_this_month":
      return "Not expected to reach it this month";
    case "missing_price":
      return "Not enough data: a price is missing";
    case "ok": {
      if (forecast.seconds_to_threshold === null) return "No threshold set";
      const time = durationLabel(forecast.seconds_to_threshold);
      return forecast.at_least
        ? `At most ${time} to threshold`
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
  const query = useQuery(aiCosts.forecast());
  const forecast = query.data;
  const canProject = hasCalls && forecast?.state !== "missing_price";
  return (
    <Card className="min-w-0 gap-3 border-t-4 border-t-amber-500">
      {" "}
      {/* gate-ignore: semantic panel hue */}
      <CardHeader>
        <SectionHeading
          icon={Activity}
          title="Month-end forecast"
          hint="Based on today’s recorded pace across this environment."
        />
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {query.isPending && (
          <CostLoading label="Loading forecast" className="h-20" />
        )}
        {query.isError && (
          <CostError
            title="Couldn’t load the forecast"
            retry={() => void query.refetch()}
          />
        )}
        {forecast && (
          <>
            <div className="text-lg font-semibold tracking-tight sm:text-2xl">
              {canProject && forecast.month_end_usd !== null ? (
                <>
                  {forecast.at_least && (
                    <span className="mr-1 text-sm">At least</span>
                  )}
                  <Money
                    usd={forecast.month_end_usd}
                    vnd={forecast.month_end_vnd}
                    currency={currency}
                    both
                  />
                </>
              ) : (
                "Forecast unavailable"
              )}
            </div>
            {canProject && (
              <p className="text-xs text-muted-foreground">
                Today’s pace {forecast.at_least && "at least "}
                <Money
                  usd={forecast.daily_rate_usd}
                  vnd={forecast.daily_rate_vnd}
                  currency={currency}
                  both
                />{" "}
                per day
              </p>
            )}
            <p className="text-sm font-medium">{forecastLabel(forecast)}</p>
            {forecast.at_least && (
              <p className="text-xs text-muted-foreground">
                {forecast.unknown_calls} calls with unknown cost today.
              </p>
            )}
            {forecast.state === "missing_price" && (
              <Link
                href={settingsHref + "#prices"}
                className="inline-flex min-h-11 items-center rounded-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Add a price
              </Link>
            )}
            <p className="mt-auto text-xs text-muted-foreground">
              As of {utcTime(forecast.as_of)}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ThresholdCard({ currency }: { currency: Currency }) {
  const query = useQuery(aiCosts.threshold());
  const forecast = useQuery(aiCosts.forecast());
  const data = query.data;
  const percent = data?.usd
    ? (Number(data.month_total_usd) / Number(data.usd)) * 100
    : 0;
  return (
    <Card className="min-w-0 gap-3 border-t-4 border-t-violet-500">
      {" "}
      {/* gate-ignore: semantic panel hue */}
      <CardHeader>
        <SectionHeading
          icon={Bell}
          title="Monthly alert threshold"
          hint="Compared with the recorded spend of the current calendar month (UTC)."
        />
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {query.isPending && (
          <CostLoading label="Loading threshold" className="h-20" />
        )}
        {query.isError && (
          <CostError
            title="Couldn’t load the threshold"
            retry={() => void query.refetch()}
          />
        )}
        {data?.usd && (
          <>
            <div className="text-lg font-semibold tracking-tight sm:text-2xl">
              <Money usd={data.usd} vnd={data.vnd} currency={currency} both />
            </div>
            <p className="text-xs text-muted-foreground">
              <Money
                usd={data.month_total_usd}
                vnd={
                  forecast.data?.month_total_usd === data.month_total_usd
                    ? forecast.data.month_total_vnd
                    : null
                }
                currency={currency}
                both
              />{" "}
              recorded this month
            </p>
            <Progress
              aria-label="Recorded spend as a share of the monthly threshold"
              value={Math.min(100, percent)}
              className="h-1.5"
              indicatorClassName={
                data.reached
                  ? "bg-destructive"
                  : forecast.data?.seconds_to_threshold != null
                    ? "bg-amber-500"
                    : undefined
              }
            />
            {data.reached ? (
              <Badge
                variant="outline"
                className="w-fit gap-1 border-transparent bg-destructive/15 font-medium text-destructive"
              >
                <BellRing className="size-3" aria-hidden />
                Threshold reached
              </Badge>
            ) : (
              <p className="text-sm font-medium">
                {forecast.data?.seconds_to_threshold != null
                  ? "Forecast to reach the threshold this month"
                  : "Below threshold"}
              </p>
            )}
          </>
        )}
        {data && !data.usd && (
          <p className="text-lg font-semibold tracking-tight">Alerts off</p>
        )}
        <Link
          href={settingsHref + "#threshold"}
          className="mt-auto inline-flex min-h-9 w-fit items-center gap-1 rounded-sm text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          Edit threshold <ArrowUpRight className="size-4" aria-hidden />
        </Link>
      </CardContent>
    </Card>
  );
}

export function quotaLabel(quota: Quota) {
  const used = Number(quota.used);
  const limit = Number(quota.limit);
  return quota.meter.endsWith("_seconds")
    ? `${(used / 3600).toFixed(1)} / ${formatNumber(limit / 3600, "en", { maximumFractionDigits: 3 })} hours`
    : `${formatNumber(used, "en")} / ${formatNumber(limit, "en")} ${quota.meter === "characters" ? "characters" : "tokens"}`;
}

function QuotaBars() {
  const query = useQuery(aiCosts.quotas());
  return (
    <Card className="min-w-0 gap-4">
      <CardHeader>
        <SectionHeading
          icon={Gauge}
          title="Free usage allowances"
          hint="Counts this environment only; the provider quota itself is shared."
        />
      </CardHeader>
      <CardContent>
        {query.isPending && <CostLoading label="Loading quota usage" />}
        {query.isError && (
          <CostError
            title="Couldn’t load quota usage"
            retry={() => void query.refetch()}
          />
        )}
        {query.data?.length === 0 && (
          <EmptyState
            variant="plain"
            className="min-h-32 p-4 sm:p-6"
            title="No free allowances configured."
            description="Add a provider quota to track free-tier headroom for this environment."
            action={{
              label: "Configure allowances",
              href: settingsHref + "#quotas",
              variant: "outline",
            }}
          />
        )}
        <ul className="space-y-4">
          {query.data?.map((quota) => {
            const name = `${quota.provider} · ${quota.meter.replaceAll("_", " ")}`;
            return (
              <li
                key={`${quota.provider}/${quota.meter}/${quota.period}`}
                className="space-y-2"
              >
                <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
                  <span className="font-medium">{name}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {quotaLabel(quota)}
                  </span>
                </div>
                <Progress
                  aria-label={name + " " + quota.period + " allowance"}
                  aria-valuetext={quotaLabel(quota)}
                  value={Math.min(
                    100,
                    (Number(quota.used) / Number(quota.limit)) * 100,
                  )}
                />
                <p className="text-xs text-muted-foreground">
                  Per {quota.period} · since {utcDay(quota.period_start)} UTC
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
  const calls = summary?.counts;
  const allIncomplete =
    calls &&
    calls.pending + calls.unknown + calls.missing_usage + calls.unpriced >=
      calls.calls;
  return (
    <div className="grid min-w-0 gap-4 sm:gap-5">
      <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Card className="min-w-0 gap-3 border-t-4 border-t-sky-500 sm:col-span-2 xl:col-span-1">
          {" "}
          {/* gate-ignore: semantic panel hue */}
          <CardHeader>
            <SectionHeading
              icon={Wallet}
              title="Recorded spend"
              hint="This month, estimated at list prices."
            />
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-3">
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
                    "No priced spend"
                  )}
                </div>
                <Comparison summary={summary} />
                {summary.top_driver && (
                  <p className="text-xs text-muted-foreground">
                    Largest increase ·{" "}
                    <Link
                      href={`${routes.admin.aiCosts}?tab=analysis&task=${encodeURIComponent(summary.top_driver.key)}`}
                      className="inline-flex min-h-11 items-center gap-1 rounded-sm font-medium break-all text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {summary.top_driver.key}
                      <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
                    </Link>{" "}
                    (+
                    <Money usd={summary.top_driver.delta_usd} />)
                  </p>
                )}
                {summary.reconciled && (
                  <p className="text-xs text-muted-foreground">
                    Reconciled ·{" "}
                    <Money {...summary.reconciled} currency={currency} both />
                  </p>
                )}
              </>
            ) : (
              <CostLoading label="Loading the monthly total" className="h-24" />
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
              title="No AI calls recorded yet"
              description="Provider usage will appear here as calls are recorded."
              action={{
                label: "Review meter prices",
                href: settingsHref + "#prices",
                variant: "outline",
              }}
            />
          )}
          <DataStatus summary={summary} />
          <FxNote fx={summary.fx} mixed={summary.mixed_fx} />
        </>
      )}
      <QuotaBars />
    </div>
  );
}
