"use client";

/**
 * Button motion adapted from Amicro (MIT), Copyright (c) 2026 Syed Subhan Uddin.
 * https://github.com/Subhan-code/Amicro--Micro-transitions-
 * Keeps its idea: a spring press, an icon and label that swap in place and a width that follows the
 * content. Borders and tone steps only; no gradient, glow or resting shadow. Every move honours
 * prefers-reduced-motion and finishes inside 300 ms.
 */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { HTMLMotionProps } from "motion/react";
import { Check, LoaderCircle, type LucideIcon } from "lucide-react";
import type { VariantProps } from "class-variance-authority";
import { buttonVariants } from "./button";
import { cn } from "@/lib/utils";

export type MorphPhase = "idle" | "busy" | "done" | "error";

export interface MorphButtonProps
  extends
    Omit<HTMLMotionProps<"button">, "children" | "ref">,
    VariantProps<typeof buttonVariants> {
  label: string;
  /** Shown instead of the label while `phase` is "busy". */
  busyLabel?: string;
  /** Shown instead of the label while `phase` is "done". */
  doneLabel?: string;
  phase?: MorphPhase;
  /** Leading icon of the idle state. */
  icon?: LucideIcon;
  /** Slides in after the label on hover and focus. */
  trailingIcon?: LucideIcon;
}

const shake = [0, -4, 4, -3, 3, 0];

export function MorphButton({
  label,
  busyLabel,
  doneLabel,
  phase = "idle",
  icon: Icon,
  trailingIcon: Trailing,
  variant,
  size,
  className,
  disabled,
  onClick,
  type = "button",
  ...rest
}: MorphButtonProps) {
  const reduce = useReducedMotion();
  const spring = reduce
    ? { duration: 0 }
    : ({ type: "spring", stiffness: 500, damping: 28 } as const);
  const busy = phase === "busy";
  const text =
    phase === "busy"
      ? (busyLabel ?? label)
      : phase === "done"
        ? (doneLabel ?? label)
        : label;
  const leading =
    phase === "busy" ? (
      <LoaderCircle
        aria-hidden="true"
        className="size-4 motion-safe:animate-spin"
      />
    ) : phase === "done" ? (
      <Check aria-hidden="true" className="size-4 stroke-[2.5]" />
    ) : Icon ? (
      <Icon aria-hidden="true" className="size-4" />
    ) : null;

  return (
    <motion.button
      layout={!reduce}
      type={type}
      disabled={disabled}
      // The old label stays in the DOM while it animates out; the name must never be both labels.
      aria-label={text}
      aria-busy={busy || undefined}
      onClick={busy ? undefined : onClick}
      whileHover={reduce || disabled || busy ? undefined : { scale: 1.02 }}
      whileTap={reduce || disabled || busy ? undefined : { scale: 0.97 }}
      animate={{ x: phase === "error" && !reduce ? shake : 0 }}
      transition={phase === "error" && !reduce ? { duration: 0.28 } : spring}
      className={cn(
        buttonVariants({ variant, size }),
        "h-auto min-h-11 gap-2 overflow-hidden rounded-full px-5 py-2 whitespace-normal",
        // The spring below does the press and hover; switch off the shared CSS version so they do not stack.
        "motion-safe:hover:not-disabled:scale-100 motion-safe:active:not-aria-[haspopup]:scale-100",
        className,
      )}
      {...rest}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={`${phase}:${text}`}
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={
            reduce
              ? { opacity: 0, transition: { duration: 0 } }
              : { opacity: 0, y: -10 }
          }
          transition={spring}
          className="inline-flex items-center gap-2"
        >
          {leading && (
            <motion.span
              initial={reduce ? false : { scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={spring}
              className="inline-flex"
            >
              {leading}
            </motion.span>
          )}
          {text}
          {Trailing && phase === "idle" && (
            <span
              aria-hidden="true"
              className="inline-flex w-0 -translate-x-1 overflow-hidden opacity-0 transition-[width,opacity,transform] duration-(--duration-fast) ease-(--ease-smooth-out) group-hover/button:w-4 group-hover/button:translate-x-0 group-hover/button:opacity-100 group-focus-visible/button:w-4 group-focus-visible/button:translate-x-0 group-focus-visible/button:opacity-100 motion-reduce:transition-none"
            >
              <Trailing className="size-4 shrink-0" />
            </span>
          )}
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
}
