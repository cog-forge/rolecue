// How a figure moved against the same-length period before it.
export type Change =
  { kind: "up" | "down"; amount: number } | { kind: "flat" | "new" | "none" };

// A relative change in percent. "new" when there was nothing before to compare with.
export function percentChange(current: number, previous: number): Change {
  if (current === previous) return { kind: "flat" };
  if (previous === 0) return { kind: "new" };
  const percent = ((current - previous) / previous) * 100;
  return { kind: percent > 0 ? "up" : "down", amount: Math.abs(percent) };
}

// An absolute change in points, for figures that are already a percentage-like score. "none" when either
// period has no score to compare.
export function pointChange(
  current: number | null,
  previous: number | null,
): Change {
  if (current === null || previous === null) return { kind: "none" };
  // Rounded to hundredths first, so 72.55 - 70 reads as 2.6 and not 2.5 because of binary fractions.
  const points = Math.round(Math.round((current - previous) * 100) / 10) / 10;
  if (points === 0) return { kind: "flat" };
  return { kind: points > 0 ? "up" : "down", amount: Math.abs(points) };
}
