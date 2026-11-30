"use client";

/**
 * Button motion adapted from Amicro "btn-29" (MIT), Copyright (c) 2026 Syed Subhan Uddin.
 * https://github.com/Subhan-code/Amicro--Micro-transitions-
 * Keeps its idea: a spring press and an icon that turns half a circle on hover and focus while the
 * button widens a little. Colours come from the theme tokens instead of fixed zinc values. While busy the
 * icon spins instead. Every move honours prefers-reduced-motion.
 */
import { motion, useReducedMotion } from "motion/react";
import type { HTMLMotionProps } from "motion/react";
import { RefreshCw, type LucideIcon } from "lucide-react";
import type { VariantProps } from "class-variance-authority";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface RotateButtonProps
  extends
    Omit<HTMLMotionProps<"button">, "children" | "ref">,
    VariantProps<typeof buttonVariants> {
  label: string;
  /** Replaces the label while `busy`. */
  busyLabel?: string;
  busy?: boolean;
  /** The icon that turns on hover. Defaults to a refresh arrow. */
  icon?: LucideIcon;
}

export function RotateButton({
  label,
  busyLabel,
  busy = false,
  icon: Icon = RefreshCw,
  variant = "outline",
  size,
  className,
  disabled,
  type = "button",
  ...rest
}: RotateButtonProps) {
  const reduce = useReducedMotion();
  const inactive = Boolean(disabled) || busy;
  const spring = reduce
    ? { duration: 0 }
    : ({ type: "spring", stiffness: 400, damping: 28 } as const);
  const text = busy ? (busyLabel ?? label) : label;
  return (
    <motion.button
      type={type}
      disabled={inactive}
      aria-busy={busy || undefined}
      initial="rest"
      animate="rest"
      whileHover={inactive || reduce ? undefined : "hover"}
      whileFocus={inactive || reduce ? undefined : "hover"}
      whileTap={inactive || reduce ? undefined : { scale: 0.97 }}
      variants={{
        rest: { paddingInline: 16, scale: 1 },
        hover: { paddingInline: 20, scale: 1.02 },
      }}
      transition={{ type: "spring", stiffness: 500, damping: 28 }}
      className={cn(
        buttonVariants({ variant, size }),
        "h-10 min-w-32 gap-2.5 rounded-2xl text-[13px] font-medium whitespace-nowrap",
        className,
      )}
      {...rest}
    >
      <motion.span
        aria-hidden="true"
        className="grid size-4 place-items-center"
        variants={{ rest: { rotate: 0 }, hover: { rotate: 180 } }}
        transition={spring}
      >
        <Icon className={cn("size-4", busy && "motion-safe:animate-spin")} />
      </motion.span>
      {text}
    </motion.button>
  );
}
