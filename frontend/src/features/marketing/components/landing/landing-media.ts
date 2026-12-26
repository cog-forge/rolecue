/** The landing changes layout once, here. The classes use the same width: `max-[860px]:`. */
export const smallScreen = () => matchMedia("(max-width: 860px)").matches;

export const reducedMotion = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;
