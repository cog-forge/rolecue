"use client";

import type { HTMLAttributes, ReactNode } from "react";
import Image from "next/image";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

type OnboardingFrameProps = HTMLAttributes<HTMLDivElement> & {
  imageSrc: string;
  imageAlt?: string;
  topBar?: ReactNode;
  progress?: ReactNode;
  heading: ReactNode;
  description: ReactNode;
  children: ReactNode;
};

/** Visual shell only; the feature owns form state, validation, and submission. */
export function OnboardingFrame({
  imageSrc,
  imageAlt = "",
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
      <div className="relative h-40 overflow-hidden bg-muted sm:h-48">
        <Image
          src={imageSrc}
          alt={imageAlt}
          fill
          priority
          sizes="(max-width: 640px) 100vw, 640px"
          className="object-cover object-center dark:brightness-75"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-card to-transparent" />
        {topBar && (
          <div className="absolute inset-x-4 top-4 z-10 flex items-center justify-end gap-3 sm:inset-x-6">
            {topBar}
          </div>
        )}
      </div>
      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.2, 0, 0, 1] }}
        className="mx-auto max-w-xl px-5 pb-6 sm:px-8 sm:pb-8"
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
