"use client";

import { useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  ANY_TIME,
  dayKey,
  dayStart,
  lastDays,
  sameRange,
  thisMonth,
  type DateRange,
} from "@/lib/date-range";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";

const presets = {
  "7d": () => lastDays(7),
  "30d": () => lastDays(30),
  "90d": () => lastDays(90),
  month: () => thisMonth(),
  all: () => ANY_TIME,
} as const;
type Preset = keyof typeof presets;
const order: readonly Preset[] = ["7d", "30d", "90d", "month", "all"];

/**
 * The one way to choose a period: common periods on the left, any two days on the right. A period is applied when it is
 * complete, so the page behind reads the data once.
 */
export function DateRangePicker({
  label,
  value,
  onChange,
  placeholder,
  allowAll = true,
  maxDays,
  className,
}: {
  label: string;
  value: DateRange;
  onChange: (range: DateRange) => void;
  /** What the button says while no period is chosen. Defaults to "All time". */
  placeholder?: string;
  /** Offers "all time". */
  allowAll?: boolean;
  /** The longest period, when the data has a limit. */
  maxDays?: number;
  className?: string;
}) {
  const t = useTranslations("common.dateRange");
  const fmt = useFormatters();
  const [open, setOpen] = useState(false);
  // The first of the two days, while the second is still to be picked.
  const [start, setStart] = useState<Date | null>(null);
  const active = order.find((preset) => sameRange(presets[preset](), value));
  const from = dayStart(value.from);
  const to = dayStart(value.to);
  const day = (date: Date) => fmt.date(date, "dayMonthYear");
  const text = active
    ? active === "all" && placeholder
      ? placeholder
      : t(`preset.${active}`)
    : from && to
      ? sameRange(value, { from: value.from, to: value.from })
        ? day(from)
        : t("between", { from: day(from), to: day(to) })
      : from
        ? t("since", { from: day(from) })
        : to
          ? t("until", { to: day(to) })
          : t("preset.all");
  const apply = (range: DateRange) => {
    onChange(range);
    setStart(null);
    setOpen(false);
  };
  const reach = (days: number) => {
    const limit = new Date(start ?? new Date());
    limit.setDate(limit.getDate() + days);
    return limit;
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setStart(null);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={`${label}: ${text}`}
          className={cn(
            "h-11 max-w-full justify-start gap-2 bg-card px-4 text-sm font-medium shadow-none",
            className,
          )}
        >
          <CalendarDays className="size-4 text-brand-primary-ink" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-left tabular-nums">
            {text}
          </span>
          <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label={label}
        className="flex w-auto max-w-[92vw] flex-col gap-3 p-3 sm:flex-row"
      >
        <div
          role="group"
          aria-label={t("presets")}
          className="flex flex-wrap gap-1 sm:w-36 sm:flex-col sm:border-r sm:pr-3"
        >
          {order
            .filter((preset) => allowAll || preset !== "all")
            .map((preset) => (
              <button
                key={preset}
                type="button"
                aria-pressed={active === preset}
                onClick={() => apply(presets[preset]())}
                className={cn(
                  "min-h-10 cursor-pointer rounded-full px-3 text-left text-sm transition-colors duration-(--duration-quick) outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
                  active === preset &&
                    "bg-brand-secondary font-semibold text-brand-secondary-foreground hover:bg-brand-secondary",
                )}
              >
                {t(`preset.${preset}`)}
              </button>
            ))}
        </div>
        <div className="flex flex-col items-center gap-2">
          <Calendar
            mode="range"
            autoFocus
            defaultMonth={to ?? from ?? new Date()}
            selected={
              start
                ? { from: start, to: start }
                : { from: from ?? undefined, to: to ?? undefined }
            }
            disabled={[
              { after: new Date() },
              ...(start && maxDays
                ? [
                    { before: reach(-(maxDays - 1)) },
                    { after: reach(maxDays - 1) },
                  ]
                : []),
            ]}
            onSelect={(_, picked) => {
              if (!start) {
                setStart(picked);
                return;
              }
              const [first, last] =
                picked < start ? [picked, start] : [start, picked];
              apply({ from: dayKey(first), to: dayKey(last) });
            }}
          />
          <p
            role="status"
            className="min-h-5 text-center text-xs text-muted-foreground"
          >
            {start ? t("pickEnd", { from: day(start) }) : t("pickStart")}
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}
