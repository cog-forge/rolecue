"use client";

import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

// Each state uses two paths with matching commands so the same points can interpolate.
const paths = {
  play: "M 8 5 L 12 7.4 L 12 16.6 L 8 19 Z M 12 7.4 L 20 12 L 20 12 L 12 16.6 Z",
  pause: "M 7 5 L 10 5 L 10 19 L 7 19 Z M 14 5 L 17 5 L 17 19 L 14 19 Z",
  stop: "M 6 6 L 12 6 L 12 18 L 6 18 Z M 12 6 L 18 6 L 18 18 L 12 18 Z",
};

export function PlaybackIcon({
  icon,
  className,
}: {
  icon: keyof typeof paths;
  className?: string;
}) {
  const reducedMotion = useReducedMotion();

  return (
    <svg
      aria-hidden="true"
      className={cn("size-4", className)}
      viewBox="0 0 24 24"
    >
      <motion.path
        fill="currentColor"
        initial={false}
        animate={{ d: paths[icon] }}
        transition={
          reducedMotion
            ? { duration: 0 }
            : { type: "spring", duration: 0.24, bounce: 0.12 }
        }
      />
    </svg>
  );
}
