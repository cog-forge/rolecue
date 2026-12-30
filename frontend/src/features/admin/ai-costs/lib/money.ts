import { formatNumber } from "@/lib/i18n/formatters";

const usdLimit = "< $0.01";

function parts(value: string) {
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
  return { negative, whole, fraction, digits: BigInt(whole + fraction) };
}

function format(
  value: string,
  unit: string,
  precision: number,
  limit: string,
  suffix = "",
  locale: "en" | "vi" = "en",
) {
  const { negative, whole, fraction, digits } = parts(value);
  const sign = negative && digits !== 0n ? "−" : "";
  const scaled = BigInt(
    whole + fraction.padEnd(precision, "0").slice(0, precision),
  );
  if (digits !== 0n && scaled === 0n && !negative) return limit;
  const rounded = scaled + (fraction[precision] >= "5" ? 1n : 0n);
  const scale = 10n ** BigInt(precision);
  const decimals = precision
    ? "." + String(rounded % scale).padStart(precision, "0")
    : "";
  return (
    sign + unit + formatNumber(rounded / scale, locale) + decimals + suffix
  );
}

export const formatUsd = (value: string) => format(value, "$", 2, usdLimit);

// Keep unit-price preview in decimal arithmetic.
export function scaleDecimal(value: string, multiplier: string, divisor = 1n) {
  const base = parts(value);
  const factor = parts(multiplier);
  const precision = base.fraction.length + factor.fraction.length + 10;
  const scaled = (base.digits * factor.digits * 10n ** 10n) / divisor;
  const text = String(scaled).padStart(precision + 1, "0");
  const result = text.slice(0, -precision) + "." + text.slice(-precision);
  return result.replace(/\.?0+$/, "");
}
