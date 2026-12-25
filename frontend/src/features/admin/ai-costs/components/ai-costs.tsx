"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { aiCosts } from "../api/ai-costs";
import type { Currency } from "../lib/money";
import { Analysis, presetRange } from "./analysis";
import { CostError } from "./cost-ui";
import { Overview } from "./overview";
import { Settings } from "./settings";
import { AdminUnitEconomicsPanel } from "@/features/analytics/components/admin-unit-economics-panel";
import { AdminOpsTelemetryPanel } from "@/features/analytics/components/admin-ops-telemetry-panel";

const tabs = ["overview", "analysis", "economics", "settings"] as const;

export function AiCosts() {
  const params = useSearchParams();
  const requestedTab = params.get("tab");
  const tab =
    requestedTab === "analysis" ||
    requestedTab === "economics" ||
    requestedTab === "settings"
      ? requestedTab
      : "overview";
  const [currency, setCurrency] = useState<Currency>("usd");
  const [month] = useState(() => presetRange("month"));
  const [entered, setEntered] = useState(false);
  const summary = useQuery(aiCosts.summary(month));
  const environment = summary.data?.environment;
  // No exchange rate recorded: every VND figure would read "not available",
  // so the VND switch is off until an admin sets a rate in Settings.
  const vndUnavailable =
    summary.data !== undefined &&
    (summary.data.fx === null || summary.data.total_vnd === null);
  const shownCurrency: Currency = vndUnavailable ? "usd" : currency;

  useEffect(() => {
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (tab !== "settings") return;
    const anchor = window.location.hash.slice(1);
    if (anchor === "threshold" || anchor === "prices") {
      document.getElementById(anchor)?.scrollIntoView();
    }
  }, [tab]);

  function changeTab(next: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    url.hash = "";
    window.history.pushState(null, "", url);
  }

  const reportFrom = params.get("from") ?? undefined;
  const reportTo = params.get("to") ?? undefined;
  const reportTask = params.get("task") ?? undefined;

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-5">
      <div
        className="t-panel-slide motion-reduce:!transform-none motion-reduce:!opacity-100 motion-reduce:!filter-none motion-reduce:!pointer-events-auto"
        data-open={entered}
      >
        <PageHeader
          title="AI Costs"
          description="Track provider spend, investigate calls and manage monthly alerts."
          meta={
            <>
              {environment && (
                <span className="rounded-md border bg-muted/40 px-2 py-0.5 text-xs font-medium text-foreground">
                  {environment}
                </span>
              )}
            </>
          }
        />
      </div>
      <Tabs
        value={tab}
        onValueChange={changeTab}
        activationMode="manual"
        className="min-w-0 gap-4 sm:gap-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b">
          <SlidingTabs
            aria-label="AI Costs views"
            tabs={tabs.map((name) => ({
              value: name,
              label: <span className="capitalize">{name}</span>,
            }))}
            value={tab}
            onValueChange={changeTab}
            className="min-w-0 flex-1 gap-0"
            listClassName="border-b-0"
            triggerClassName="min-h-10 px-2 py-2 sm:px-4"
          />
          {tab !== "settings" && (
            <div
              role="group"
              aria-label="Display currency"
              className="mb-1 flex rounded-lg bg-muted p-0.5"
            >
              {(["usd", "vnd"] as const).map((value) => (
                <Button
                  key={value}
                  variant={shownCurrency === value ? "outline" : "ghost"}
                  className="h-8 motion-reduce:transition-none"
                  aria-pressed={shownCurrency === value}
                  disabled={value === "vnd" && vndUnavailable}
                  title={
                    value === "vnd" && vndUnavailable
                      ? "VND is not available: some of this month has no recorded exchange rate. Add one in Settings."
                      : undefined
                  }
                  onClick={() => setCurrency(value)}
                >
                  {value.toUpperCase()}
                </Button>
              ))}
            </div>
          )}
        </div>
        <TabsContent value="overview" className="min-w-0">
          {summary.isError ? (
            <CostError
              title="Couldn’t load the monthly overview"
              retry={() => void summary.refetch()}
            />
          ) : (
            <Overview
              summary={summary.data}
              filter={month}
              currency={shownCurrency}
            />
          )}
        </TabsContent>
        <TabsContent value="analysis" className="min-w-0">
          <Analysis
            key={JSON.stringify([reportFrom, reportTo, reportTask])}
            currency={shownCurrency}
            from={reportFrom}
            to={reportTo}
            task={reportTask}
          />
        </TabsContent>
        <TabsContent value="economics" className="min-w-0 space-y-5">
          <AdminOpsTelemetryPanel />
          <AdminUnitEconomicsPanel />
        </TabsContent>
        <TabsContent value="settings" className="min-w-0">
          <Settings fx={summary.data?.fx ?? null} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
