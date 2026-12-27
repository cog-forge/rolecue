"use client";

import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { ClearFilter } from "@/components/data-table/filter-bar";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { salaryCurrencies, type SalaryCurrency } from "@/lib/salary/currency";
import { salaryAmount } from "@/lib/salary/salary-range";
import { cn } from "@/lib/utils";
import {
  BOARD_SALARY_STEPS,
  withSalaryCurrency,
  type BoardFilters,
} from "../utils/board-filters";

const choice =
  "min-h-10 cursor-pointer rounded-full border px-3.5 text-sm font-medium tabular-nums transition-colors duration-(--duration-quick) outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const chosen =
  "border-brand-primary/40 bg-brand-secondary text-brand-secondary-foreground";
const open = "bg-card hover:border-brand-primary/40 hover:bg-muted";

// Currency and amount in one place: amounts are never compared across currencies, so an amount is chosen under its own.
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
  const from = (step: number, unit: SalaryCurrency) =>
    t("from", { amount: salaryAmount(step, unit, fmt) });
  const text = !currency
    ? t("all")
    : minSalary
      ? from(Number(minSalary), currency)
      : t("paidIn", { currency });
  return (
    <div className="relative min-w-0">
      <Popover>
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
          aria-label={t("label")}
          className="w-[min(22rem,92vw)] space-y-4"
        >
          {salaryCurrencies.map((unit) => (
            <div
              key={unit}
              role="group"
              aria-label={t("paidIn", { currency: unit })}
              className="space-y-2"
            >
              <p className="text-sm font-semibold">{unit}</p>
              <div className="flex flex-wrap gap-2">
                {["", ...BOARD_SALARY_STEPS[unit].map(String)].map((step) => {
                  const on = currency === unit && (minSalary ?? "") === step;
                  return (
                    <button
                      key={step}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        onChange({
                          ...withSalaryCurrency(filters, unit),
                          minSalary: step,
                        })
                      }
                      className={cn(choice, on ? chosen : open)}
                    >
                      {step ? from(Number(step), unit) : t("any")}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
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
