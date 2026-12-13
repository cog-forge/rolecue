"use client";

import type { ReactNode } from "react";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type HTMLMotionProps,
  type Transition,
  type Variants,
} from "motion/react";
import { cn } from "@/lib/utils";

/** Shared easing curve aligned with --ease-smooth-out in globals.css. */
export const MOTION_EASE = [0.22, 1, 0.36, 1] as const;

export const MOTION_SPRING: Transition = {
  type: "spring",
  stiffness: 460,
  damping: 38,
  mass: 0.85,
};

export const MOTION_PRESS_SPRING: Transition = {
  type: "spring",
  stiffness: 600,
  damping: 34,
  mass: 0.7,
};

export const MOTION_FAST: Transition = {
  duration: 0.16,
  ease: MOTION_EASE,
};

export const MOTION_NORMAL: Transition = {
  duration: 0.22,
  ease: MOTION_EASE,
};

/**
 * Route-level entrance wrapper for workspace, auth, and wizard pages.
 * Keeps layout intact and settles quickly without blocking interaction.
 */
export function PageTransition({
  routeKey,
  children,
  className,
}: {
  routeKey: string;
  children: ReactNode;
  className?: string;
}) {
  const reducedMotion = useReducedMotion();

  if (reducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      key={routeKey}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={MOTION_NORMAL}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** Subtle upward fade-in for cards, banners, and page sections. */
export function MotionFade({
  children,
  className,
  delay = 0,
  y = 8,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  y?: number;
} & Omit<HTMLMotionProps<"div">, "initial" | "animate" | "transition">) {
  const reducedMotion = useReducedMotion();

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        reducedMotion
          ? { duration: 0 }
          : { duration: 0.24, delay, ease: MOTION_EASE }
      }
      className={className}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

const staggerContainerVariants: Variants = {
  hidden: {},
  visible: (stagger = 0.035) => ({
    transition: {
      staggerChildren: stagger,
    },
  }),
};

const staggerItemVariants: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.22, ease: MOTION_EASE },
  },
};

/** Container that staggers child MotionStaggerItem elements smoothly. */
export function MotionStagger({
  children,
  className,
  stagger = 0.035,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  stagger?: number;
} & Omit<HTMLMotionProps<"div">, "variants" | "initial" | "animate">) {
  const reducedMotion = useReducedMotion();

  if (reducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      variants={staggerContainerVariants}
      custom={stagger}
      initial="hidden"
      animate="visible"
      className={className}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

/** Individual staggered item inside a MotionStagger container. */
export function MotionStaggerItem({
  children,
  className,
  ...rest
}: {
  children: ReactNode;
  className?: string;
} & Omit<HTMLMotionProps<"div">, "variants">) {
  const reducedMotion = useReducedMotion();

  if (reducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div variants={staggerItemVariants} className={className} {...rest}>
      {children}
    </motion.div>
  );
}

/**
 * Smooth height + opacity reveal for contextual toolbars, filter bars,
 * inline diffs, and collapsible sections.
 */
export function MotionCollapse({
  open,
  children,
  className,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
}) {
  const reducedMotion = useReducedMotion();

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="motion-collapse"
          initial={reducedMotion ? false : { opacity: 0, height: 0, y: -4 }}
          animate={{ opacity: 1, height: "auto", y: 0 }}
          exit={
            reducedMotion
              ? { opacity: 0 }
              : { opacity: 0, height: 0, y: -4 }
          }
          transition={
            reducedMotion
              ? { duration: 0 }
              : { duration: 0.2, ease: MOTION_EASE }
          }
          className={cn("overflow-hidden", className)}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Smooth cross-fade + subtle shift when swapping keyed content (titles, steps, previews). */
export function MotionPresenceSwap({
  swapKey,
  children,
  className,
  y = 4,
}: {
  swapKey: string;
  children: ReactNode;
  className?: string;
  y?: number;
}) {
  const reducedMotion = useReducedMotion();

  if (reducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={swapKey}
        initial={{ opacity: 0, y }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -y }}
        transition={{ duration: 0.15, ease: MOTION_EASE }}
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
