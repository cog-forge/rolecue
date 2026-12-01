"use client";

/**
 * Button motion adapted from Amicro "btn-1" slide arrow (MIT), Copyright (c) 2026 Syed Subhan Uddin.
 * https://github.com/Subhan-code/Amicro--Micro-transitions-
 * Keeps its idea: on hover and focus the leading icon slides out and an arrow slides in after the label,
 * with a spring press. Without a leading icon only the arrow slides in. Colours come from the theme tokens.
 * The icons are decorative, so the name stays the label. Reduced motion shows the resting state only.
 *
 * It renders a link when `href` is given and a button otherwise; both look the same.
 */
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, type LucideIcon } from "lucide-react";
import type { VariantProps } from "class-variance-authority";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MotionLink = motion.create(Link);

export interface ArrowButtonProps extends VariantProps<typeof buttonVariants> {
  label: string;
  /** Slides out as the arrow slides in. */
  icon?: LucideIcon;
  /** The icon that slides in. Defaults to a right arrow. */
  arrow?: LucideIcon;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  "aria-describedby"?: string;
  /** Overrides the name when the screen needs to say which item it acts on. */
  "aria-label"?: string;
}

export function ArrowButton({
  label,
  icon: Icon,
  arrow: Arrow = ArrowRight,
  href,
  onClick,
  disabled = false,
  variant = "default",
  size,
  className,
  "aria-describedby": describedBy,
  "aria-label": ariaLabel,
}: ArrowButtonProps) {
  const reduce = useReducedMotion();
  const live = !disabled && !reduce;
  const spring = reduce
    ? { duration: 0 }
    : ({ type: "spring", stiffness: 600, damping: 28 } as const);
  const motionProps = {
    initial: "rest",
    animate: "rest",
    whileHover: live ? "hover" : undefined,
    whileFocus: live ? "hover" : undefined,
    whileTap: live ? { scale: 0.97 } : undefined,
    variants: { rest: { scale: 1 }, hover: { scale: 1.02 } },
    transition: { type: "spring", stiffness: 500, damping: 28 },
    className: cn(
      buttonVariants({ variant, size }),
      "h-10 rounded-2xl px-4 text-[13px] font-medium whitespace-nowrap",
      className,
    ),
  } as const;
  const inner = (
    <>
      {Icon && (
        <motion.span
          aria-hidden="true"
          className="grid shrink-0 place-items-center overflow-hidden"
          variants={{
            rest: { width: 16, opacity: 1, marginRight: 10, x: 0 },
            hover: { width: 0, opacity: 0, marginRight: 0, x: -8 },
          }}
          transition={spring}
        >
          <Icon className="size-4 shrink-0" />
        </motion.span>
      )}
      <span>{label}</span>
      <motion.span
        aria-hidden="true"
        className="grid shrink-0 place-items-center overflow-hidden"
        variants={{
          rest: { width: 0, opacity: 0, marginLeft: 0, x: 8 },
          hover: { width: 16, opacity: 1, marginLeft: 10, x: 0 },
        }}
        transition={spring}
      >
        <Arrow className="size-4 shrink-0" />
      </motion.span>
    </>
  );
  if (href && !disabled)
    return (
      <MotionLink
        href={href}
        aria-describedby={describedBy}
        aria-label={ariaLabel}
        {...motionProps}
      >
        {inner}
      </MotionLink>
    );
  return (
    <motion.button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-describedby={describedBy}
      aria-label={ariaLabel}
      {...motionProps}
    >
      {inner}
    </motion.button>
  );
}
