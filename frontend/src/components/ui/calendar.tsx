"use client";

import type { ComponentProps } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale } from "next-intl";
import { DayPicker } from "react-day-picker";
import { enUS, vi } from "react-day-picker/locale";
import { cn } from "@/lib/utils";

const navButton =
  "grid size-9 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors duration-(--duration-quick) outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-disabled:pointer-events-none aria-disabled:opacity-40";

/** A month of days in the workspace's colours, on react-day-picker. */
export function Calendar({
  className,
  ...props
}: ComponentProps<typeof DayPicker>) {
  const locale = useLocale();
  return (
    <DayPicker
      locale={locale === "vi" ? vi : enUS}
      weekStartsOn={1}
      className={cn("w-fit select-none", className)}
      classNames={{
        months: "relative",
        month: "space-y-3",
        month_caption:
          "flex h-9 items-center justify-center text-sm font-semibold first-letter:uppercase",
        nav: "absolute inset-x-0 top-0 flex justify-between",
        button_previous: navButton,
        button_next: navButton,
        month_grid: "border-collapse",
        weekday: "size-9 text-xs font-medium text-muted-foreground",
        week: "[&>td]:py-0.5",
        day: "p-0 text-center text-sm tabular-nums",
        day_button:
          "grid size-9 cursor-pointer place-items-center rounded-full transition-colors duration-(--duration-quick) outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:hover:bg-transparent",
        today: "font-bold text-brand-primary-ink",
        outside: "text-muted-foreground/60",
        disabled: "text-muted-foreground/40",
        range_start:
          "rounded-l-full bg-brand-secondary [&>button]:bg-brand-primary [&>button]:text-brand-primary-foreground [&>button]:hover:bg-brand-primary",
        range_end:
          "rounded-r-full bg-brand-secondary [&>button]:bg-brand-primary [&>button]:text-brand-primary-foreground [&>button]:hover:bg-brand-primary",
        range_middle: "bg-brand-secondary text-brand-secondary-foreground",
        hidden: "invisible",
      }}
      components={{
        Chevron: ({ orientation }) =>
          orientation === "left" ? (
            <ChevronLeft className="size-4" aria-hidden />
          ) : (
            <ChevronRight className="size-4" aria-hidden />
          ),
      }}
      {...props}
    />
  );
}
