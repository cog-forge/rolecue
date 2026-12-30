"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, Check } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { MOTION_NORMAL } from "@/components/motion";
import { cn } from "@/lib/utils";

export type StepState = "done" | "current" | "upcoming" | "blocked";

export type StepItem = {
  id: string;
  label: string;
  /** Replaces the label on screen, for a label that shimmers while it works. */
  content?: ReactNode;
  state: StepState;
  /** One line about where the step stands, or why it cannot be opened yet. */
  detail?: string;
  /** Where the step opens. A step without one is only a marker. */
  href?: string;
  onSelect?: () => void;
};

const track: Record<StepState, string> = {
  done: "bg-chart-2",
  current: "bg-muted",
  upcoming: "bg-muted",
  blocked: "bg-destructive",
};

const words: Record<StepState, string> = {
  done: "font-medium text-foreground",
  current: "font-semibold text-brand-primary-ink",
  upcoming: "text-muted-foreground",
  blocked: "font-semibold text-destructive",
};

/**
 * The one step bar of every flow with more than one step: one line per step that fills as the flow goes on, with the name
 * under it. A finished step is a link back to it. When the bar is too narrow for every name, one line under it names the step
 * you are on.
 */
export function StepBar({
  label,
  steps,
  className,
}: {
  label: string;
  steps: readonly StepItem[];
  className?: string;
}) {
  const t = useTranslations("common.steps");
  const reducedMotion = useReducedMotion();
  const wide = steps.length > 3;
  const links = steps.some((step) => step.href);
  const Frame = links ? "nav" : "div";
  const position = steps.findIndex((step) => step.state === "current");
  return (
    <Frame
      aria-label={links ? label : undefined}
      className={cn("@container w-full", className)}
    >
      <ol aria-label={label} className="flex w-full gap-1.5 @md:gap-2.5">
        {steps.map((step, index) => {
          const current = step.state === "current";
          const body = (
            <>
              <span
                aria-hidden
                className={cn(
                  "block h-1.5 overflow-hidden rounded-full transition-colors duration-(--duration-fast) motion-reduce:transition-none",
                  track[step.state],
                )}
              >
                {current && (
                  <motion.span
                    initial={reducedMotion ? false : { scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={reducedMotion ? { duration: 0 } : MOTION_NORMAL}
                    className="block h-full origin-left rounded-full bg-brand-primary"
                  />
                )}
              </span>
              <span
                className={cn(
                  "mt-2 flex min-w-0 items-center gap-1.5 text-sm",
                  words[step.state],
                  wide
                    ? "sr-only @4xl:not-sr-only @4xl:mt-2 @4xl:flex"
                    : "sr-only @md:not-sr-only @md:mt-2 @md:flex",
                )}
              >
                {step.state === "done" ? (
                  <Check
                    aria-hidden
                    className="size-3.5 shrink-0 stroke-[2.5] text-tone-mint"
                  />
                ) : step.state === "blocked" ? (
                  <AlertTriangle aria-hidden className="size-3.5 shrink-0" />
                ) : null}
                <span className="truncate">{step.content ?? step.label}</span>
                <span className="sr-only">
                  {step.state !== "upcoming" && ` ${t(step.state)}`}
                  {step.detail && ` ${step.detail}`}
                </span>
              </span>
            </>
          );
          const shape = "block w-full min-w-0 pt-2 pb-1 text-left";
          const opens = cn(
            shape,
            "cursor-pointer rounded-lg outline-none [&>span:last-child]:underline-offset-4 hover:[&>span:last-child]:underline focus-visible:ring-3 focus-visible:ring-ring/50",
          );
          return (
            <li
              key={step.id}
              title={step.detail}
              aria-current={current ? "step" : undefined}
              data-step={index + 1}
              className="min-w-0 flex-1"
            >
              {step.href ? (
                <Link href={step.href} className={opens}>
                  {body}
                </Link>
              ) : step.onSelect ? (
                <button type="button" onClick={step.onSelect} className={opens}>
                  {body}
                </button>
              ) : (
                <span className={shape}>{body}</span>
              )}
            </li>
          );
        })}
      </ol>
      {position >= 0 && (
        <p
          aria-hidden
          className={cn(
            "flex items-baseline gap-2 text-sm",
            wide ? "@4xl:hidden" : "@md:hidden",
          )}
        >
          <span className="text-muted-foreground tabular-nums">
            {position + 1}/{steps.length}
          </span>
          <span className="min-w-0 truncate font-semibold text-brand-primary-ink">
            {steps[position].content ?? steps[position].label}
          </span>
        </p>
      )}
    </Frame>
  );
}
