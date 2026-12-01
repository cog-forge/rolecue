"use client";

/**
 * Button motion adapted from Amicro "btn-32" text reveal (MIT), Copyright (c) 2026 Syed Subhan Uddin.
 * https://github.com/Subhan-code/Amicro--Micro-transitions-
 * Keeps its idea: a leading icon that turns and a label that rolls up to an identical copy on hover and
 * focus, with a spring press. Colours come from the theme tokens. The copy of the label is hidden from
 * assistive technology, so the name stays the label. Reduced motion shows the resting state only.
 *
 * It renders a link when `href` is given and a button otherwise; both look the same.
 */
import type { Ref } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { Plus, type LucideIcon } from "lucide-react";
import type { VariantProps } from "class-variance-authority";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MotionLink = motion.create(Link);
const LABEL_HEIGHT = 18;

export interface CreateButtonProps extends VariantProps<typeof buttonVariants> {
  label: string;
  /** The icon that turns on hover. Defaults to a plus. */
  icon?: LucideIcon;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  "aria-describedby"?: string;
  /** Overrides the name when the screen needs to say which item it acts on. */
  "aria-label"?: string;
  /** Ref to the link, for a screen that returns focus to it. */
  linkRef?: Ref<HTMLAnchorElement>;
}

export function CreateButton({
  label,
  icon: Icon = Plus,
  href,
  onClick,
  disabled = false,
  variant = "default",
  size,
  className,
  "aria-describedby": describedBy,
  "aria-label": ariaLabel,
  linkRef,
}: CreateButtonProps) {
  const reduce = useReducedMotion();
  const live = !disabled && !reduce;
  const spring = reduce
    ? { duration: 0 }
    : ({ type: "spring", stiffness: 400, damping: 28 } as const);
  const motionProps = {
    initial: "rest",
    animate: "rest",
    whileHover: live ? "hover" : undefined,
    whileFocus: live ? "hover" : undefined,
    whileTap: live ? { scale: 0.97 } : undefined,
    variants: {
      rest: { scale: 1 },
      hover: { scale: 1.02 },
    },
    transition: { type: "spring", stiffness: 500, damping: 28 },
    className: cn(
      buttonVariants({ variant, size }),
      "h-10 min-w-32 gap-2.5 rounded-2xl px-4 text-[13px] font-medium whitespace-nowrap",
      className,
    ),
  } as const;
  const inner = (
    <>
      <motion.span
        aria-hidden="true"
        className="grid size-4 place-items-center"
        variants={{ rest: { rotate: 0 }, hover: { rotate: 90 } }}
        transition={spring}
      >
        <Icon className="size-4" />
      </motion.span>
      <span
        className="relative block overflow-hidden"
        style={{ height: LABEL_HEIGHT }}
      >
        <motion.span
          className="flex flex-col"
          variants={{ rest: { y: 0 }, hover: { y: -LABEL_HEIGHT } }}
          transition={spring}
        >
          <span
            className="block"
            style={{ height: LABEL_HEIGHT, lineHeight: `${LABEL_HEIGHT}px` }}
          >
            {label}
          </span>
          <span
            aria-hidden="true"
            className="block"
            style={{ height: LABEL_HEIGHT, lineHeight: `${LABEL_HEIGHT}px` }}
          >
            {label}
          </span>
        </motion.span>
      </span>
    </>
  );
  if (href && !disabled)
    return (
      <MotionLink
        ref={linkRef}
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
