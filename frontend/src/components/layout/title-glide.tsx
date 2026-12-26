"use client";

import { useLayoutEffect, useRef, type MouseEvent } from "react";

// How long a page may take to show its title and still look like the answer to the click.
const FRESH_MS = 900;

type Place = { left: number; top: number; size: number };

let left: { at: number; places: Map<string, Place> } | null = null;

/** Notes where the words of a clicked row or card stand, in case one of them is the title of the page it opens. */
export function rememberTitles(event: MouseEvent<HTMLElement>) {
  const target = event.target as HTMLElement;
  const row = target.closest<HTMLElement>("tr, li, article");
  if (!row || !row.querySelector("a[href]")) return;
  const places = new Map<string, Place>();
  for (const node of row.querySelectorAll<HTMLElement>("a, span, p, h2, h3")) {
    const text = node.textContent?.trim();
    if (!text || text.length < 3 || places.has(text)) continue;
    const { left, top } = node.getBoundingClientRect();
    places.set(text, {
      left,
      top,
      size: parseFloat(getComputedStyle(node).fontSize),
    });
  }
  left = { at: performance.now(), places };
}

/** Lets the title of a page come from the row that opened it, instead of appearing out of nowhere. */
export function TitleGlide({ title }: { title: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const heading = marker.current?.closest("h1");
    const from = left?.places.get(title);
    const fresh = left && performance.now() - left.at < FRESH_MS;
    if (!fresh || !from || !heading?.animate) return;
    left = null;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const to = heading.getBoundingClientRect();
    const size = parseFloat(getComputedStyle(heading).fontSize);
    const style = getComputedStyle(document.documentElement);
    heading.animate(
      [
        {
          transformOrigin: "0 0",
          // The new page opens at its top, wherever the list was scrolled to.
          transform: `translate(${from.left - to.left}px, ${from.top - to.top - window.scrollY}px) scale(${from.size / size || 1})`,
        },
        { transformOrigin: "0 0", transform: "none" },
      ],
      {
        duration: parseFloat(style.getPropertyValue("--duration-slow")) || 400,
        easing:
          style.getPropertyValue("--ease-smooth-out").trim() || "ease-out",
      },
    );
  }, [title]);
  return <span ref={marker} hidden />;
}
