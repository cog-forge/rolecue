/**
 * Shared formatting utilities for RoleCue Admin Billing & Finance.
 *
 * Rules:
 * - Money: USD cents from the API, shown as "$1,234.56".
 * - Coin counts use the active locale's grouping ("1,500" in English).
 * - Timezone: Vietnam Time (UTC+7 / Asia/Ho_Chi_Minh).
 *   Tables: dd/MM/yyyy HH:mm
 *   Daily reports: dd/MM/yyyy
 * - Coins and real money are ALWAYS separate fields and never mixed.
 */

import { defaultLocale, type AppLocale } from "@/lib/i18n/config";
import {
  formatDate,
  formatNumber,
  formatPercent,
  formatUsdCents,
  type Formatters,
} from "@/lib/i18n/formatters";

// Money reads the same in every UI language; coin counts group like any other number in the
// active locale ("1,500" / "1.500").
export function formatUSD(cents: number | null | undefined): string {
  if (cents == null || Number.isNaN(cents)) return "$0.00";
  return formatUsdCents(Math.round(cents));
}

export function formatCoinAmount(
  coins: number | null | undefined,
  locale: AppLocale = defaultLocale,
): string {
  if (coins == null || Number.isNaN(coins)) return "0";
  return formatNumber(Math.round(coins), locale);
}

// Coins with their unit in the active language ("1,500 coins" / "1.500 xu").
export function formatCoins(
  coins: number | null | undefined,
  fmt: Pick<Formatters, "coins">,
): string {
  if (coins == null || Number.isNaN(coins)) return fmt.coins(0);
  return fmt.coins(Math.round(coins));
}

export function formatDateTime(
  isoOrDate: string | Date | null | undefined,
  locale: AppLocale = defaultLocale,
): string {
  if (!isoOrDate) return "-";
  return formatDate(isoOrDate, locale, "vietnamDateTime") || "-";
}

export function formatDateOnly(
  isoOrDate: string | Date | null | undefined,
  locale: AppLocale = defaultLocale,
): string {
  if (!isoOrDate) return "-";
  // A plain YYYY-MM-DD is already a calendar day, the same one everywhere.
  const day =
    typeof isoOrDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate);
  return (
    formatDate(isoOrDate, locale, day ? "calendarDay" : "vietnamDay") || "-"
  );
}

export function formatPercentChange(
  pct: number | null | undefined,
  locale: AppLocale = defaultLocale,
): {
  text: string;
  isPositive: boolean;
  isNeutral: boolean;
} {
  if (pct == null || Number.isNaN(pct)) {
    return { text: "0.0%", isPositive: false, isNeutral: true };
  }
  const isNeutral = Math.abs(pct) < 0.05;
  const isPositive = pct > 0;
  const prefix = isPositive ? "+" : "";
  return {
    text: `${prefix}${formatPercent(pct, locale)}`,
    isPositive,
    isNeutral,
  };
}

export { encodeCSVRow, sanitizeCSVCell } from "@/lib/csv";
