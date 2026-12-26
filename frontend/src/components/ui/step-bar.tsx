"use client";

import { useId, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, Check } from "lucide-react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { MOTION_SPRING } from "@/components/motion";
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

const dot: Record<StepState, string> = {
  done: "bg-brand-secondary text-brand-secondary-foreground",
  current: "text-brand-primary-foreground",
  upcoming: "bg-muted text-muted-foreground",
  blocked: "bg-destructive text-white",
};

/**
 * The one step bar of every flow with more than one step. A finished step is a link back to it. When the bar is too narrow
 * for every name, only the step you are on keeps its name; the others keep their number.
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
  const groupId = useId();
  const reducedMotion = useReducedMotion();
  const wide = steps.length > 3;
  const links = steps.some((step) => step.href);
  const Frame = links ? "nav" : "div";
  return (
    <Frame
      aria-label={links ? label : undefined}
      className={cn("@container w-full", className)}
    >
      <LayoutGroup id={groupId}>
        <ol
          aria-label={label}
          className="flex w-full items-center rounded-2xl bg-card px-3 py-1 shadow-card ring-1 ring-border/70 sm:px-4"
        >
          {steps.map((step, index) => {
            const current = step.state === "current";
            const named = current || step.state === "blocked";
            const body = (
              <>
                <span
                  aria-hidden
                  className={cn(
                    "relative isolate grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums transition-colors duration-(--duration-fast) ease-(--ease-smooth-out) motion-reduce:transition-none",
                    dot[step.state],
                  )}
                >
                  {current && (
                    <motion.span
                      layoutId="current-step"
                      transition={
                        reducedMotion ? { duration: 0 } : MOTION_SPRING
                      }
                      className="absolute inset-0 -z-10 rounded-full bg-brand-primary"
                    />
                  )}
                  {step.state === "done" ? (
                    <Check className="size-3.5 stroke-[2.5]" />
                  ) : step.state === "blocked" ? (
                    <AlertTriangle className="size-3.5" />
                  ) : (
                    index + 1
                  )}
                </span>
                <span
                  className={cn(
                    "truncate text-sm",
                    current
                      ? "font-semibold text-foreground"
                      : step.state === "blocked"
                        ? "font-semibold text-destructive"
                        : step.state === "done"
                          ? "font-medium text-foreground"
                          : "text-muted-foreground",
                    !named &&
                      (wide
                        ? "sr-only @4xl:not-sr-only @4xl:truncate"
                        : "sr-only @md:not-sr-only @md:truncate"),
                  )}
                >
                  {step.content ?? step.label}
                </span>
                <span className="sr-only">
                  {step.state !== "upcoming" && ` ${t(step.state)}`}
                  {step.detail && ` ${step.detail}`}
                </span>
              </>
            );
            const shape =
              "flex min-h-11 min-w-0 items-center gap-2 rounded-full px-0.5 outline-none @md:px-1.5";
            const opens = cn(
              shape,
              "cursor-pointer transition-colors duration-(--duration-quick) hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
            );
            return (
              <li
                key={step.id}
                title={step.detail}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "flex items-center",
                  // Narrow bars keep the room for the name of the step you are on.
                  current
                    ? "min-w-0"
                    : cn(
                        "shrink-0",
                        wide
                          ? "@4xl:min-w-0 @4xl:shrink"
                          : "@md:min-w-0 @md:shrink",
                      ),
                  index < steps.length - 1 && "grow",
                )}
              >
                {step.href ? (
                  <Link href={step.href} className={opens}>
                    {body}
                  </Link>
                ) : step.onSelect ? (
                  <button
                    type="button"
                    onClick={step.onSelect}
                    className={opens}
                  >
                    {body}
                  </button>
                ) : (
                  <span className={shape}>{body}</span>
                )}
                {index < steps.length - 1 && (
                  <span
                    aria-hidden
                    className={cn(
                      "mx-0.5 h-0.5 min-w-2 flex-1 rounded-full @md:mx-1 transition-colors duration-(--duration-fast)",
                      // Six dots and a name leave no room for lines on a phone.
                      wide && "min-w-0.5 opacity-0 @md:min-w-2 @md:opacity-100",
                      step.state === "done"
                        ? "bg-brand-primary/50"
                        : "bg-border",
                    )}
                  />
                )}
              </li>
            );
          })}
        </ol>
      </LayoutGroup>
    </Frame>
  );
}
