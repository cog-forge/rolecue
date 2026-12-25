export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export const mix = (from: number, to: number, share: number) =>
  from + (to - from) * share;

/** Slow at both ends: 0 to 0, 1 to 1. */
export const smoothstep = (share: number) => share * share * (3 - 2 * share);

/**
 * How far a section taller than the screen has been scrolled through: 0 when its top meets the top of the screen,
 * 1 when its bottom meets the bottom.
 */
export function sectionProgress(top: number, height: number, screen: number) {
  const span = height - screen;
  return span <= 0 ? 1 : clamp(-top / span, 0, 1);
}
