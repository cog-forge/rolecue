"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
              <span className="text-xs">UTC reporting</span>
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
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b pb-2">
          <TabsList
            aria-label="AI Costs views"
            variant="line"
            className="!h-11 max-w-full p-0"
          >
            {tabs.map((name) => (
              <TabsTrigger
                key={name}
                value={name}
                className="min-h-11 px-3 capitalize motion-reduce:transition-none"
              >
                {name}
              </TabsTrigger>
            ))}
          </TabsList>
          {tab !== "settings" && (
            <div
              role="group"
              aria-label="Display currency"
              className="flex rounded-lg bg-muted p-1"
            >
              {(["usd", "vnd"] as const).map((value) => (
                <Button
                  key={value}
                  variant={currency === value ? "outline" : "ghost"}
                  className="min-h-11 motion-reduce:transition-none"
                  aria-pressed={currency === value}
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
              currency={currency}
            />
          )}
        </TabsContent>
        <TabsContent value="analysis" className="min-w-0">
          <Analysis
            key={JSON.stringify([reportFrom, reportTo, reportTask])}
            currency={currency}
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
