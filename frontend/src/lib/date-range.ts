// A period of whole days in the viewer's time zone, as "YYYY-MM-DD". Both ends are included; null leaves a side open.
export type DateRange = Readonly<{ from: string | null; to: string | null }>;

export const ANY_TIME: DateRange = { from: null, to: null };

export function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Midnight of the day, in the viewer's time zone. Null for anything that is not a real day. */
export function dayStart(key: string | null | undefined) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key ?? "");
  if (!match) return null;
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  return dayKey(date) === key ? date : null;
}

/** The last `days` days, today included. */
export function lastDays(days: number, now = new Date()): DateRange {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  from.setDate(from.getDate() - (days - 1));
  return { from: dayKey(from), to: dayKey(now) };
}

export function thisMonth(now = new Date()): DateRange {
  return {
    from: dayKey(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: dayKey(now),
  };
}

export function sameRange(a: DateRange, b: DateRange) {
  return a.from === b.from && a.to === b.to;
}

/** The instants the API takes: the start is included, the end (midnight after the last day) is not. */
export function rangeInstants(range: DateRange) {
  const from = dayStart(range.from);
  const last = dayStart(range.to);
  const to = last
    ? new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1)
    : null;
  return { from: from?.toISOString() ?? null, to: to?.toISOString() ?? null };
}
