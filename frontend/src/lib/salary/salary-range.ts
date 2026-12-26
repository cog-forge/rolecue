import type { Formatters } from "@/lib/i18n/formatters";
import type { SalaryCurrency } from "./currency";

// How a salary is shown everywhere: US dollars as `fmt.usd` writes them, dong with the locale's separators and
// the currency code. The amounts are the stored ones, never converted.

export type SalaryRange = {
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: SalaryCurrency;
};

// "$1,000" / "1.000 USD", "20,000,000 VND". The non-breaking space keeps the code on the same line as its amount.
export function salaryAmount(
  amount: number,
  currency: SalaryCurrency,
  fmt: Pick<Formatters, "number" | "usd">,
) {
  return currency === "USD"
    ? fmt.usd(amount)
    : `${fmt.number(amount)}\u00a0${currency}`;
}

// "$1,000 – $2,000", "20,000,000 – 30,000,000 VND", or null when the posting has no amount. Every new posting has
// both amounts; the screen's own words ("From …", "Up to …") are only for an older posting that has one of them.
export function salaryRange(
  { salary_min: min, salary_max: max, salary_currency: currency }: SalaryRange,
  fmt: Pick<Formatters, "number" | "usd">,
  words: { from: (amount: string) => string; upTo: (amount: string) => string },
) {
  if (min !== null && max !== null)
    return currency === "USD"
      ? fmt.usd(min, max)
      : min === max
        ? salaryAmount(min, currency, fmt)
        : `${fmt.number(min)} – ${salaryAmount(max, currency, fmt)}`;
  if (min !== null) return words.from(salaryAmount(min, currency, fmt));
  if (max !== null) return words.upTo(salaryAmount(max, currency, fmt));
  return null;
}

// A range whose maximum is more than three times its minimum tells candidates little about the pay.
export const isWideSalaryRange = (min: number, max: number) => max > 3 * min;
