import type { AppLocale } from "@/lib/i18n/config";
import { formatNumber } from "@/lib/i18n/formatters";

// Thousands separators while an amount is typed: the form keeps plain digits ("20000000") and the input
// shows them grouped ("20,000,000" / "20.000.000").

// Any separator a user may type or paste, whatever the interface language groups with.
const separators = /[\s.,'’]/g;
const isSeparator = (char: string | undefined) =>
  char !== undefined && char.search(separators) === 0;

// The digits of a typed amount. Text that is not an amount ("20tr", "-5") is kept as typed, so validation
// refuses it instead of the form guessing another number.
export function ungroupDigits(text: string) {
  const digits = text.replace(separators, "");
  return /^\d*$/.test(digits) ? digits.replace(/^0+(?=\d)/, "") : text;
}

export function groupDigits(value: string, locale: AppLocale) {
  if (!/^\d+$/.test(value)) return value;
  const separator = formatNumber(1_000, locale).charAt(1);
  return value.replace(/\B(?=(\d{3})+$)/g, separator);
}

// Where the caret goes after `typed` became `shown`: after the same number of digits as before. A forward
// delete that only removed a separator steps over it, or the key would never get past it.
export function caretAfterGrouping(
  typed: string,
  caret: number,
  shown: string,
  forwardDelete = false,
) {
  const digitsBefore = typed.slice(0, caret).replace(separators, "").length;
  let position = 0;
  for (let seen = 0; position < shown.length && seen < digitsBefore; position++)
    if (!isSeparator(shown[position])) seen++;
  return forwardDelete && isSeparator(shown[position])
    ? position + 1
    : position;
}
