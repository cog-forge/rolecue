"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { ClearFilter } from "@/components/data-table/filter-bar";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { salaryCurrencies, type SalaryCurrency } from "@/lib/salary/currency";
import { salaryAmount } from "@/lib/salary/salary-range";
import { cn } from "@/lib/utils";
import {
  BOARD_SALARY_RANGE,
  withSalaryCurrency,
  type BoardFilters,
} from "../utils/board-filters";

// Currency and minimum amount in one popover: changes stay in draft until Apply is clicked.
export function SalaryFilter({
  filters,
  onChange,
}: {
  filters: BoardFilters;
  onChange: (patch: Partial<BoardFilters>) => void;
}) {
  const t = useTranslations("candidate.jobBoard.filters.salary");
  const fmt = useFormatters();
  const { salaryCurrency: currency, minSalary } = filters;
  const [open, setOpen] = useState(false);
  const [draftCurrency, setDraftCurrency] = useState<SalaryCurrency>(
    currency || "USD",
  );
  const [draftAmount, setDraftAmount] = useState<number>(
    minSalary ? Number(minSalary) : 0,
  );

  const from = (amount: number, unit: SalaryCurrency) =>
    t("from", { amount: salaryAmount(amount, unit, fmt) });
  const text = !currency
    ? t("all")
    : minSalary
      ? from(Number(minSalary), currency)
      : t("paidIn", { currency });

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setDraftCurrency(currency || "USD");
      setDraftAmount(minSalary ? Number(minSalary) : 0);
    }
    setOpen(next);
  };

  const range = BOARD_SALARY_RANGE[draftCurrency];

  const handleReset = () => {
    onChange(withSalaryCurrency(filters, ""));
    setOpen(false);
  };

  const handleApply = () => {
    onChange({
      ...withSalaryCurrency(filters, draftCurrency),
      minSalary: draftAmount > 0 ? String(draftAmount) : "",
    });
    setOpen(false);
  };

  return (
    <div className="relative min-w-0">
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label={`${t("label")}: ${text}`}
            className={cn(
              "h-11 w-full justify-between gap-2 bg-card px-4 text-sm font-medium shadow-none hover:bg-muted sm:w-auto",
              currency &&
                "border-brand-primary/40 bg-brand-secondary/60 pr-12 text-brand-secondary-foreground hover:bg-brand-secondary [&>svg:last-child]:hidden",
            )}
          >
            <span className="truncate">{text}</span>
            <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          aria-label={t("title")}
          className="w-[min(21rem,92vw)] space-y-4 p-4"
        >
          <div className="space-y-3">
            <p className="text-sm font-semibold">{t("title")}</p>
            <div
              role="group"
              aria-label={t("currencyLabel")}
              className="inline-flex rounded-full bg-muted p-1"
            >
              {salaryCurrencies.map((unit) => {
                const active = draftCurrency === unit;
                return (
                  <button
                    key={unit}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setDraftCurrency(unit);
                      setDraftAmount(0);
                    }}
                    className={cn(
                      "min-h-8 cursor-pointer rounded-full px-3.5 text-sm font-medium transition-colors duration-(--duration-quick) outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      active
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {unit}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-medium tabular-nums">
              {draftAmount > 0 ? from(draftAmount, draftCurrency) : t("any")}
            </p>
            <Slider
              aria-label={t("title")}
              min={range.min}
              max={range.max}
              step={range.step}
              value={[draftAmount]}
              onValueChange={([next]) => setDraftAmount(next ?? 0)}
            />
            <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
              <span>{t("anyShort")}</span>
              <span>{salaryAmount(range.max, draftCurrency, fmt)}</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              onClick={handleReset}
            >
              {t("reset")}
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-9"
              onClick={handleApply}
            >
              {t("apply")}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {currency && (
        <ClearFilter
          name={text}
          onClear={() => onChange(withSalaryCurrency(filters, ""))}
        />
      )}
    </div>
  );
}
