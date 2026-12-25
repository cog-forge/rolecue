"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import { IconTile, type IconTileTone } from "@/components/ui/icon-tile";
import type { Change } from "../utils/compare";
import { CountUp } from "@/components/motion/count-up";
import { Delta } from "./delta";

// One headline figure: a label, the number counting up and how it moved against the previous period.
export function KpiCard({
  label,
  icon,
  iconTone,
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
  icon: LucideIcon;
  /** The pastel of the subject, from lib/tone.ts. */
  iconTone: IconTileTone;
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
        "h-full gap-3 rounded-3xl py-5 [--card-spacing:--spacing(5)]",
        href && "transition-shadow hover:ring-2 hover:ring-primary/40",
      )}
    >
      <div className="space-y-3 px-(--card-spacing)">
        <p className="flex items-center gap-3 text-sm leading-tight font-semibold text-muted-foreground">
          <IconTile icon={icon} tone={iconTone} />
          <span>{label}</span>
        </p>
        <p className="font-heading text-4xl leading-none font-extrabold tabular-nums">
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
        "block min-w-0 rounded-3xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
    >
      {frame}
    </Link>
  ) : (
    <div className={cn("min-w-0", className)}>{frame}</div>
  );
}
