"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Activity } from "lucide-react";
import { useReducedMotion } from "motion/react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { useFormatters } from "@/lib/i18n/use-formatters";
import type { RecruiterOverview } from "../schemas/overview-schema";
import { subjectTone } from "@/lib/tone";
import { OverviewCard } from "./overview-card";

const modes = ["applications", "interviews"] as const;
type Mode = (typeof modes)[number];
const dayMs = 86_400_000;

type Point = {
  start: number;
  previousStart: number;
  current: number;
  previous: number;
};

// This period against the one before it, bucket by bucket, for applications received or interviews
// completed. The lines draw in when the chart appears and when the period or the series changes.
export function ActivityCard({
  overview,
  className,
}: {
  overview: RecruiterOverview;
  className?: string;
}) {
  const t = useTranslations("recruiter.dashboard.activity");
  const fmt = useFormatters();
  const reduce = useReducedMotion();
  const [mode, setMode] = useState<Mode>("applications");
  const gradient = `activity-${useId().replace(/:/g, "")}`;
  const { window, previous_window: previous, activity } = overview;
  const step = activity.bucket_days * dayMs;
  const rows: Point[] = activity.buckets.map((bucket, index) => ({
    start: Date.parse(window.from) + index * step,
    previousStart: Date.parse(previous.from) + index * step,
    current: mode === "applications" ? bucket.applications : bucket.interviews,
    previous:
      mode === "applications"
        ? bucket.previous_applications
        : bucket.previous_interviews,
  }));
  const hasData = rows.some((row) => row.current > 0 || row.previous > 0);
  const config = {
    current: { label: t("current"), color: "var(--rolecue-brand-blue)" },
    previous: { label: t("previous"), color: "var(--muted-foreground)" },
  } satisfies ChartConfig;
  const total = rows.reduce((sum, row) => sum + row.current, 0);

  return (
    <OverviewCard
      id="recruiter-activity"
      title={t("title")}
      icon={Activity}
      iconTone={subjectTone.practice}
      description={activity.bucket_days === 7 ? t("weekly") : t("daily")}
      className={className}
      action={
        <SlidingTabs
          variant="pill"
          aria-label={t("mode")}
          value={mode}
          onValueChange={(value) => setMode(value as Mode)}
          tabs={modes.map((value) => ({ value, label: t(value) }))}
          className="w-auto"
          listClassName="h-auto w-auto bg-muted/60 p-1"
          triggerClassName="h-auto flex-none px-3 py-1.5 text-xs font-medium"
        />
      }
    >
      {hasData ? (
        <ChartContainer
          config={config}
          className="aspect-auto h-60 w-full sm:h-72"
          role="group"
          aria-label={t("chartLabel", { mode: t(mode) })}
        >
          <ComposedChart
            accessibilityLayer
            data={rows}
            margin={{ top: 10, right: 12, bottom: 4, left: 0 }}
          >
            <defs>
              <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                <stop
                  offset="0%"
                  stopColor="var(--color-current)"
                  stopOpacity={0.22}
                />
                <stop
                  offset="100%"
                  stopColor="var(--color-current)"
                  stopOpacity={0.015}
                />
              </linearGradient>
            </defs>
            <CartesianGrid
              vertical={false}
              stroke="var(--border)"
              strokeDasharray="3 5"
            />
            <XAxis
              dataKey="start"
              tickFormatter={(value: number) =>
                fmt.date(value, "vietnamShortDate")
              }
              tickLine={false}
              axisLine={false}
              tickMargin={10}
              minTickGap={24}
            />
            <YAxis
              allowDecimals={false}
              domain={[0, "auto"]}
              tickFormatter={(value: number) => fmt.number(value)}
              tickLine={false}
              axisLine={false}
              tickMargin={6}
              width={36}
            />
            <ChartTooltip
              isAnimationActive={!reduce}
              content={
                <ChartTooltipContent
                  hideLabel
                  formatter={(value, _, item) => {
                    const point = item.payload as Point;
                    const current = item.dataKey === "current";
                    return (
                      <div className="flex w-full flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <div>
                          <div className="font-medium">
                            {current ? t("current") : t("previous")}
                          </div>
                          <div className="text-muted-foreground">
                            {fmt.date(
                              current ? point.start : point.previousStart,
                              "vietnamShortDate",
                            )}
                          </div>
                        </div>
                        <span className="font-semibold tabular-nums">
                          {fmt.number(Number(value))}
                        </span>
                      </div>
                    );
                  }}
                />
              }
            />
            <Area
              key={`current-${mode}-${window.days}`}
              dataKey="current"
              name={t("current")}
              type="monotone"
              stroke="var(--color-current)"
              strokeWidth={2.5}
              fill={`url(#${gradient})`}
              isAnimationActive={!reduce}
              animationDuration={900}
              animationEasing="ease-out"
              activeDot={{ r: 4 }}
            />
            <Line
              key={`previous-${mode}-${window.days}`}
              dataKey="previous"
              name={t("previous")}
              type="monotone"
              stroke="var(--color-previous)"
              strokeWidth={2}
              strokeDasharray="5 5"
              dot={false}
              isAnimationActive={!reduce}
              animationDuration={900}
              animationBegin={150}
              animationEasing="ease-out"
              activeDot={{ r: 4 }}
            />
          </ComposedChart>
        </ChartContainer>
      ) : (
        <div className="grid h-60 place-content-center justify-items-center gap-3 text-center text-sm text-muted-foreground sm:h-72">
          <Activity className="size-5" aria-hidden />
          <p>{t("empty")}</p>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-xs text-muted-foreground">
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="w-4 border-t-2 border-rolecue-brand" />
            {t("current")}
          </li>
          <li className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="w-4 border-t-2 border-dashed border-muted-foreground"
            />
            {t("previous")}
          </li>
        </ul>
        <p className="font-medium">
          {t(
            mode === "applications" ? "totalApplications" : "totalInterviews",
            {
              count: total,
            },
          )}
        </p>
      </div>
    </OverviewCard>
  );
}
