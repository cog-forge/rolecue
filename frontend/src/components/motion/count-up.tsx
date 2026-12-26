"use client";

import { useEffect, useRef, useState } from "react";
import { animate, useReducedMotion } from "motion/react";
import { MOTION_EASE, MOTION_SECONDS } from "@/components/motion";

// Numbers that already counted up in this visit, by their `once` key.
const played = new Set<string>();

// A number that counts up to its value when it appears or changes. While it moves, assistive technology reads the
// finished value and the moving digits are hidden from it; once it rests there is one plain number. Reduced motion
// shows the value at once.
export function CountUp({
  value,
  format,
  once,
}: {
  value: number;
  format: (value: number) => string;
  /** Names the number, so it counts up the first time it is shown and never again in this visit. */
  once?: string;
}) {
  const reduce = useReducedMotion();
  const [still] = useState(() => once !== undefined && played.has(once));
  const [shown, setShown] = useState(0);
  const [rested, setRested] = useState<number | null>(null);
  const from = useRef(0);
  useEffect(() => {
    if (reduce || still) return;
    const controls = animate(from.current, value, {
      // Twice the slow step: the digits are read while they move.
      duration: MOTION_SECONDS.slow * 2,
      ease: MOTION_EASE,
      onUpdate: (latest) => {
        from.current = latest;
        setShown(latest);
      },
      onComplete: () => {
        setRested(value);
        if (once !== undefined) played.add(once);
      },
    });
    return () => controls.stop();
  }, [value, reduce, still, once]);
  if (reduce || still || rested === value) return format(value);
  return (
    <>
      <span aria-hidden="true">{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
