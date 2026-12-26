import { clamp, mix, smoothstep } from "./scroll-math";

/** Scroll before the first stop and after the last one, in stops. */
const LEAD = 0.55;
const TAIL = 0.45;

/** How deep each stop is: 0 at the surface, 1 on the sea floor. */
const DEPTHS = [0.2, 0.82, 1, 0.6, 0.16];

export const DIVE_STOPS = DEPTHS.length;
const LAST = DIVE_STOPS - 1;
const LENGTH = LAST + LEAD + TAIL;

type Point = readonly [x: number, y: number];

// Where Cue swims at each stop, as a share of the screen. On a phone Cue keeps clear of the picture.
const CUE_PATH: readonly Point[] = [
  [0.155, 0.67],
  [0.17, 0.68],
  [0.155, 0.66],
  [0.17, 0.68],
  [0.155, 0.66],
];
const CUE_PATH_SMALL: readonly Point[] = [
  [0.66, 0.36],
  [0.7, 0.31],
  [0.66, 0.36],
  [0.04, 0.4],
  [0.66, 0.36],
];

/** The share of the section's scroll at which a stop rests in the middle of its stay. */
export const stopProgress = (stop: number) => (stop + LEAD) / LENGTH;

/** The position on the line of stops, before easing: 0 is the first stop, negative is still above it. */
export const divePosition = (progress: number) => progress * LENGTH - LEAD;

/** Each stop holds still for about half of its scroll, then gives way to the next one. */
export function dwell(position: number) {
  const held = clamp(position, -LEAD, LAST + TAIL);
  const stop = Math.floor(held);
  return stop + smoothstep(clamp((held - stop - 0.24) / 0.52, 0, 1));
}

/** The stop whose words and picture are on, or -1 while the page is still at the surface. */
export function activeStop(position: number) {
  if (position < -LEAD * 0.3) return -1;
  return clamp(Math.round(dwell(position)), 0, LAST);
}

export function diveDepth(eased: number) {
  if (eased < 0) return mix(DEPTHS[0], 0, clamp(-eased / LEAD, 0, 1));
  const at = clamp(eased, 0, LAST);
  const stop = Math.min(LAST - 1, Math.floor(at));
  return mix(DEPTHS[stop], DEPTHS[stop + 1], at - stop);
}

/** How much of the way out of the sea the page has gone after the last stop, 0 to 1. */
export const diveExit = (position: number) =>
  clamp((position - LAST) / TAIL, 0, 1);

/** Cue swims an arc between two stops, away from the picture. */
export function cuePoint(eased: number, small: boolean) {
  const path = small ? CUE_PATH_SMALL : CUE_PATH;
  const stop = clamp(Math.floor(eased), 0, LAST - 1);
  const share = clamp(eased - stop, 0, 1);
  const arc = Math.sin(share * Math.PI);
  return {
    x: mix(path[stop][0], path[stop + 1][0], share) + (small ? 0 : arc * 0.16),
    y: mix(path[stop][1], path[stop + 1][1], share) + arc * 0.06,
  };
}

/** The pictures sit on a drum that turns as the page scrolls. `offset` is how many stops a picture is from the front. */
export function cardPose(offset: number, width: number, small: boolean) {
  const angle = offset * 46;
  const radius = (width / 1.5) * 1.75;
  const back = -width * 0.5 * (1 - Math.cos((angle * Math.PI) / 180));
  const distance = Math.abs(offset);
  return {
    transform: `perspective(1700px) translate3d(${back}px,0,${-radius}px) rotateX(${-angle}deg) translateZ(${radius}px) rotateY(-7deg)`,
    opacity: clamp(
      small ? 1.25 - distance * 1.5 : 1.75 - distance * 1.35,
      0,
      1,
    ),
    zIndex: 100 - Math.round(distance * 10),
  };
}
