/** One colour range of a grade: from just above the previous band's up_to to up_to percent inclusive. */
export type GradeBand = { up_to: number; label: string; color: string };

export const MAX_GRADE_BANDS = 20;

// The same three the API answers for a Recruiter who saved none: red to half the points, amber to 70
// percent, green above. A Candidate's practice report always uses these.
export const DEFAULT_GRADE_BANDS: GradeBand[] = [
  { up_to: 50, label: "", color: "#dc2626" },
  { up_to: 70, label: "", color: "#d97706" },
  { up_to: 100, label: "", color: "#16a34a" },
];

export function gradeBand(
  earned: number,
  max: number,
  bands: readonly GradeBand[],
) {
  if (!(max > 0)) return null;
  const percent = (earned / max) * 100;
  // A hair of slack, so 7 of 10 is 70 percent and not 70.00000000000001.
  return bands.find((band) => percent <= band.up_to + 1e-9) ?? null;
}

/** What a band list must satisfy before it is saved; null when it does. */
export function gradeBandProblem(bands: readonly GradeBand[]) {
  let previous = -1;
  for (const band of bands) {
    if (!Number.isInteger(band.up_to) || band.up_to < 0 || band.up_to > 100)
      return "range";
    if (band.up_to <= previous) return "order";
    if (!/^#[0-9a-f]{6}$/i.test(band.color)) return "color";
    previous = band.up_to;
  }
  return previous === 100 ? null : "end";
}

/** Splits the widest band in two, so a new range never breaks the order. Null when none can be split. */
export function addGradeBand(bands: readonly GradeBand[], color: string) {
  if (bands.length >= MAX_GRADE_BANDS) return null;
  let at = -1;
  let width = 1;
  bands.forEach((band, i) => {
    const size = band.up_to - (i === 0 ? 0 : bands[i - 1].up_to);
    if (size > width) {
      width = size;
      at = i;
    }
  });
  if (at < 0) return null;
  const from = at === 0 ? 0 : bands[at - 1].up_to;
  const next = [...bands];
  next.splice(at, 0, { up_to: from + Math.floor(width / 2), label: "", color });
  return next;
}
