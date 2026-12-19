"use client";

import { useId, type ReactNode } from "react";
import Link from "next/link";
import { useReducedMotion } from "motion/react";
import { Area, AreaChart } from "recharts";
import { Card } from "@/components/ui/card";
import { ChartContainer } from "@/components/ui/chart";
import { cn } from "@/lib/utils";
import { accentBar } from "@/lib/accent";
import type { Change } from "../utils/compare";
import { CountUp } from "./count-up";
import { Delta } from "./delta";

// One headline figure: a label, the number counting up, how it moved against the previous period and,
// where there is a series behind it, a small animated sparkline.
export function KpiCard({
  label,
  value,
  format,
  change,
  changeUnit,
  comparison,
  spark,
  href,
  className,
  footer,
}: {
  label: string;
  value: number | null;
  format: (value: number) => string;
  change?: Change;
  changeUnit?: "percent" | "points";
  // What the figure is compared with, for example "Previous 30 days: 13".
  comparison?: string;
  spark?: number[];
  href?: string;
  className?: string;
  footer?: ReactNode;
}) {
  const reduce = useReducedMotion();
  const gradient = `kpi-${useId().replace(/:/g, "")}`;
  const data = spark?.map((point, index) => ({ index, point }));
  const frame = (
    <Card
      className={cn(
        "h-full gap-3 rounded-xl py-4 shadow-none [--card-spacing:--spacing(5)]",
        accentBar(label),
        href && "transition-colors hover:bg-muted/40",
      )}
    >
      <div className="space-y-2 px-(--card-spacing)">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="text-3xl font-semibold tracking-tight tabular-nums">
          {value === null ? (
            <span aria-hidden="true">–</span>
          ) : (
            <CountUp value={value} format={format} />
          )}
        </p>
        <div className="flex min-h-5 flex-wrap items-center gap-x-2 gap-y-0.5">
          {change && <Delta change={change} unit={changeUnit} />}
          {comparison && (
            <span className="text-xs text-muted-foreground">{comparison}</span>
          )}
        </div>
      </div>
      {data && data.some((item) => item.point > 0) ? (
        <ChartContainer
          config={{ point: { label, color: "var(--rolecue-brand-blue)" } }}
          className="aspect-auto h-12 w-full px-0"
          aria-hidden
        >
          <AreaChart
            accessibilityLayer={false}
            data={data}
            margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
          >
            <defs>
              <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor="var(--color-point)"
                  stopOpacity={0.25}
                />
                <stop
                  offset="100%"
                  stopColor="var(--color-point)"
                  stopOpacity={0.02}
                />
              </linearGradient>
            </defs>
            <Area
              dataKey="point"
              type="monotone"
              stroke="var(--color-point)"
              strokeWidth={2}
              fill={`url(#${gradient})`}
              dot={false}
              isAnimationActive={!reduce}
              animationDuration={900}
              animationEasing="ease-out"
            />
          </AreaChart>
        </ChartContainer>
      ) : (
        footer && <div className="px-(--card-spacing)">{footer}</div>
      )}
    </Card>
  );
  return href ? (
    <Link
      href={href}
      className={cn(
        "block min-w-0 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
    >
      {frame}
    </Link>
  ) : (
    <div className={cn("min-w-0", className)}>{frame}</div>
  );
}
