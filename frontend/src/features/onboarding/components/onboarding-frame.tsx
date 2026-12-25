"use client";

import type { HTMLAttributes, ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { MOTION_NORMAL } from "@/components/motion";
import { Cue } from "@/components/cue/cue";
import { cn } from "@/lib/utils";

type OnboardingFrameProps = HTMLAttributes<HTMLDivElement> & {
  topBar?: ReactNode;
  progress?: ReactNode;
  heading: ReactNode;
  description: ReactNode;
  children: ReactNode;
};

/** Visual shell only; the feature owns form state, validation, and submission. */
export function OnboardingFrame({
  topBar,
  progress,
  heading,
  description,
  children,
  className,
  ...props
}: OnboardingFrameProps) {
  const reduceMotion = useReducedMotion();

  return (
    <div
      data-slot="onboarding-form"
      className={cn(
        "overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-lg",
        className,
      )}
      {...props}
    >
      <div className="relative flex h-40 items-end justify-center bg-hero sm:h-48">
        <Cue mood="hello" className="w-36 sm:w-44" />
        {topBar && (
          <div className="absolute inset-x-4 top-4 z-10 flex items-center justify-end gap-3 sm:inset-x-6">
            {topBar}
          </div>
        )}
      </div>
      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={MOTION_NORMAL}
        className="mx-auto max-w-xl px-5 pt-6 pb-6 sm:px-8 sm:pb-8"
      >
        {progress}
        <div className="mx-auto mb-6 max-w-md space-y-2 text-center sm:mb-7">
          {heading}
          {description}
        </div>
        {children}
      </motion.div>
    </div>
  );
}
