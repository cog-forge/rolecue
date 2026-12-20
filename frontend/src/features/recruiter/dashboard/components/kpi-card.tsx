"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { accentBar } from "@/lib/accent";
import type { Change } from "../utils/compare";
import { CountUp } from "./count-up";
import { Delta } from "./delta";

// One headline figure: a label, the number counting up and how it moved against the previous period.
export function KpiCard({
  label,
  value,
  format,
  change,
  changeUnit,
  comparison,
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
  href?: string;
  className?: string;
  footer?: ReactNode;
}) {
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
      {footer && <div className="px-(--card-spacing)">{footer}</div>}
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
