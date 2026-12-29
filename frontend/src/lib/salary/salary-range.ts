import type { Formatters } from "@/lib/i18n/formatters";
import type { SalaryCurrency } from "./currency";

// All posting salaries are shown in US dollars as `fmt.usd` writes them.

export type SalaryRange = {
  salary_min: number | null;
  salary_max: number | null;
  salary_currency?: SalaryCurrency;
};

// "$1,000" / "1.000 USD".
export function salaryAmount(
  amount: number,
  fmt: Pick<Formatters, "usd">,
) {
  return fmt.usd(amount);
}

// "$1,000 – $2,000", or null when the posting has no amount. Every new posting has
// both amounts; the screen's own words ("From …", "Up to …") are only for an older posting that has one of them.
export function salaryRange(
  { salary_min: min, salary_max: max }: SalaryRange,
  fmt: Pick<Formatters, "usd">,
  words: { from: (amount: string) => string; upTo: (amount: string) => string },
) {
  if (min !== null && max !== null) return fmt.usd(min, max);
  if (min !== null) return words.from(fmt.usd(min));
  if (max !== null) return words.upTo(fmt.usd(max));
  return null;
}
