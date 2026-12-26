"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { DotLottieReact } from "@lottiefiles/dotlottie-react";
import { cn } from "@/lib/utils";

export const LOTTIE_STEPS = [
  { id: "recruitment", src: "/lottie/Recruitment.lottie" },
  { id: "interview", src: "/lottie/Interview.lottie" },
  { id: "hired", src: "/lottie/Hired.lottie" },
] as const;

export const ROTATION_INTERVAL_MS = 3800;

export type HeroLottieSequenceProps = {
  reducedMotion?: boolean;
  /** Shows this one picture and never moves on to the next. */
  only?: (typeof LOTTIE_STEPS)[number]["id"];
  /** The width; the height follows. */
  className?: string;
};

function subscribeMediaQuery(callback: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => {};
  }
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener?.("change", callback);
  return () => mq.removeEventListener?.("change", callback);
}

function getMediaQuerySnapshot() {
  if (typeof window === "undefined" || !window.matchMedia) {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getMediaQueryServerSnapshot() {
  return false;
}

const emptySubscribe = () => () => {};

export function HeroLottieSequence({
  reducedMotion,
  only,
  className,
}: HeroLottieSequenceProps = {}) {
  const mediaQueryReduced = useSyncExternalStore(
    subscribeMediaQuery,
    getMediaQuerySnapshot,
    getMediaQueryServerSnapshot,
  );
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  // Not motion's useReducedMotion: it already answers true in the first client render, which then differs from
  // the server's HTML.
  const shouldReduceMotion = reducedMotion ?? mediaQueryReduced;

  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (shouldReduceMotion || only) {
      return;
    }

    const timer = setInterval(() => {
      setIndex((current) => (current + 1) % LOTTIE_STEPS.length);
    }, ROTATION_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [shouldReduceMotion, only]);

  const activeIndex = shouldReduceMotion ? 1 : index;
  const activeStep =
    LOTTIE_STEPS.find((step) => step.id === only) ?? LOTTIE_STEPS[activeIndex];

  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none relative flex aspect-4/3 items-center justify-center select-none",
        className,
      )}
      data-active-step={activeStep.id}
      data-testid="hero-lottie-sequence"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          animate={{ opacity: 1, scale: 1 }}
          className="size-full"
          exit={
            shouldReduceMotion
              ? undefined
              : {
                  opacity: 0,
                  scale: 0.98,
                  transition: { duration: 0.3, ease: [0.22, 1, 0.36, 1] },
                }
          }
          initial={
            shouldReduceMotion
              ? false
              : {
                  opacity: 0,
                  scale: 1.02,
                }
          }
          key={activeStep.id}
          transition={{
            duration: shouldReduceMotion ? 0 : 0.45,
            ease: [0.22, 1, 0.36, 1],
          }}
        >
          {mounted && (
            <DotLottieReact
              autoplay={!shouldReduceMotion}
              className="size-full object-contain"
              loop={!shouldReduceMotion}
              src={activeStep.src}
            />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
