"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { FilmReel } from "../../lib/film-reel";
import { captionAt, filmProgress, HELLO_AT, pickFilm } from "../../lib/film";
import { clamp, mix, sectionProgress, smoothstep } from "../../lib/scroll-math";
import { reducedMotion, smallScreen } from "./landing-media";

/** The frames start to load when the section is this many screens away. */
const LOAD_AHEAD = 2.5;

const savesData = () =>
  Boolean(
    (navigator as Navigator & { connection?: { saveData?: boolean } })
      .connection?.saveData,
  );

/**
 * Opens the picture to the full screen and plays the scene with the scroll. `onHello` runs when the page scrolls past
 * the greeting, going down.
 */
export function useScrollFilm(onHello: () => void) {
  const section = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [caption, setCaption] = useState(-1);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const greet = useEffectEvent(onHello);

  useEffect(() => {
    const root = section.current;
    const screen = canvas.current;
    if (!root || !screen) return;
    const still = reducedMotion();
    const reel = new FilmReel(screen, () => setFailed(true));
    let last = 0;
    let request = 0;

    const paint = () => {
      const box = root.getBoundingClientRect();
      const height = innerHeight;
      // Without motion the page shows one picture of the scene, already open.
      const opened = still
        ? 1
        : smoothstep(clamp(-box.top / (height * 0.7), 0, 1));
      const played = still
        ? 1
        : filmProgress(sectionProgress(box.top, box.height, height));
      if (!still && box.top < height * LOAD_AHEAD && box.bottom > -height)
        reel.load(pickFilm(innerWidth, height), savesData() ? 4 : 1);
      reel.show(played);

      if (frame.current)
        frame.current.style.clipPath =
          opened === 1
            ? "none"
            : `inset(${mix(34, 0, opened)}% ${mix(smallScreen() ? 6 : 14, 0, opened)}% -2% round ${mix(44, 0, opened)}px)`;
      if (title.current)
        title.current.style.opacity = String(1 - clamp(opened * 1.6, 0, 1));

      const isOpen = opened > 0.9;
      setOpen(isOpen);
      setCaption(isOpen ? captionAt(played) : -1);
      // A jump over the greeting, from a link or the scroll bar, stays silent.
      if (last < HELLO_AT && played >= HELLO_AT && played - last < 0.3) greet();
      last = played;
    };
    const scroll = () => {
      cancelAnimationFrame(request);
      request = requestAnimationFrame(paint);
    };
    const resize = () => {
      reel.resize();
      scroll();
    };

    resize();
    addEventListener("scroll", scroll, { passive: true });
    addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(request);
      removeEventListener("scroll", scroll);
      removeEventListener("resize", resize);
      reel.dispose();
    };
  }, []);

  return { section, title, frame, canvas, caption, open, failed };
}
