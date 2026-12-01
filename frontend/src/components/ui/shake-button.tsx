"use client";

/**
 * Button motion adapted from Amicro "btn-9" shake (MIT), Copyright (c) 2026 Syed Subhan Uddin.
 * https://github.com/Subhan-code/Amicro--Micro-transitions-
 * Keeps its idea: on hover and focus the icon shakes, a short warning before something is removed. With a
 * destructive variant the tone already says so, so the shake is the only motion. Reduced motion shows the
 * resting state only.
 */
import { motion, useReducedMotion } from "motion/react";
import type { HTMLMotionProps } from "motion/react";
import { Trash2, type LucideIcon } from "lucide-react";
import type { VariantProps } from "class-variance-authority";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface ShakeButtonProps
  extends
    Omit<HTMLMotionProps<"button">, "children" | "ref">,
    VariantProps<typeof buttonVariants> {
  label: string;
  /** The icon that shakes. Defaults to a bin. */
  icon?: LucideIcon;
}

export function ShakeButton({
  label,
  icon: Icon = Trash2,
  variant = "destructive",
  size,
  className,
  disabled,
  type = "button",
  ...rest
}: ShakeButtonProps) {
  const reduce = useReducedMotion();
  const live = !disabled && !reduce;
  return (
    <motion.button
      type={type}
      disabled={disabled}
      initial="rest"
      animate="rest"
      whileHover={live ? "hover" : undefined}
      whileFocus={live ? "hover" : undefined}
      whileTap={live ? { scale: 0.97 } : undefined}
      className={cn(
        buttonVariants({ variant, size }),
        "h-10 gap-2.5 rounded-2xl px-4 text-[13px] font-medium whitespace-nowrap",
        className,
      )}
      {...rest}
    >
      <motion.span
        aria-hidden="true"
        className="grid size-4 place-items-center"
        variants={{
          rest: { y: 0, rotate: 0 },
          hover: {
            y: [0, -2, 0, -2, 0],
            rotate: [0, -10, 10, -10, 0],
            transition: { duration: 0.35 },
          },
        }}
      >
        <Icon className="size-4" />
      </motion.span>
      {label}
    </motion.button>
  );
}
