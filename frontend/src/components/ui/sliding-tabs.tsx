"use client";

import * as React from "react";
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useReducedMotion,
  type Transition,
  type Variants,
} from "motion/react";
import { cn } from "@/lib/utils";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type SlidingTab = {
  value: string;
  // What the trigger shows. A node, so a tab can carry a title with a summary line or a status mark.
  label: React.ReactNode;
  content: React.ReactNode;
  disabled?: boolean;
};

// A spring that settles fast without overshooting: the indicator and the panels both feel attached to
// the pointer instead of floating.
const indicatorSpring: Transition = {
  type: "spring",
  stiffness: 520,
  damping: 42,
  mass: 0.9,
};
const panelSpring: Transition = {
  type: "spring",
  stiffness: 380,
  damping: 38,
  mass: 0.9,
};
const panelFade: Transition = { duration: 0.16, ease: "easeOut" };
// How far a panel travels while it enters or leaves, in pixels. It is a hint of direction, not a full
// page slide, so a tall panel never sweeps across the whole screen.
const panelTravel = 36;

const panelVariants: Variants = {
  enter: (direction: number) => ({ x: direction * panelTravel, opacity: 0 }),
  center: {
    x: 0,
    opacity: 1,
    transition: { x: panelSpring, opacity: panelFade },
  },
  exit: (direction: number) => ({
    x: direction * -panelTravel,
    opacity: 0,
    transition: { x: panelSpring, opacity: { duration: 0.1 } },
  }),
};

// Tabs whose active mark slides between triggers on a spring, and whose panel slides in from the side
// the new tab lies on. Radix owns the tablist (arrow keys, roving focus, aria-selected); the panel is
// drawn here because a Radix panel unmounts the moment its tab is deselected, which leaves nothing to
// animate out. Panels are plain tabpanels wired to their triggers by id.
//
// Reduced motion keeps the same layout and swaps instantly. Content is mounted only while it is the
// active panel, so put remote state in a query cache rather than in the panel.
export function SlidingTabs({
  tabs,
  value,
  defaultValue,
  onValueChange,
  className,
  listClassName,
  panelClassName,
  "aria-label": ariaLabel,
}: {
  tabs: SlidingTab[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  className?: string;
  listClassName?: string;
  panelClassName?: string;
  "aria-label"?: string;
}) {
  const baseId = React.useId();
  const reducedMotion = useReducedMotion();
  const [inner, setInner] = React.useState(defaultValue ?? tabs[0]?.value);
  const active = value ?? inner;
  const index = Math.max(
    0,
    tabs.findIndex((tab) => tab.value === active),
  );
  const current = tabs[index];

  // Which side the next panel enters from follows the order of the tabs. Adjusting this while rendering
  // (rather than in an effect) keeps the direction in step with the very render that swaps the panel.
  const [previous, setPrevious] = React.useState(index);
  const [direction, setDirection] = React.useState(1);
  if (index !== previous) {
    setPrevious(index);
    setDirection(index > previous ? 1 : -1);
  }

  const triggerId = (tab: string) => `${baseId}-trigger-${tab}`;
  const panelId = (tab: string) => `${baseId}-panel-${tab}`;
  const change = (next: string) => {
    if (value === undefined) setInner(next);
    onValueChange?.(next);
  };

  if (!current) return null;
  return (
    <Tabs
      value={active}
      onValueChange={change}
      className={cn("gap-4", className)}
    >
      <LayoutGroup id={baseId}>
        <TabsList
          variant="line"
          aria-label={ariaLabel}
          className={cn(
            "h-auto w-full items-stretch justify-start gap-1 border-b p-0 group-data-horizontal/tabs:h-auto",
            listClassName,
          )}
        >
          {tabs.map((tab) => (
            <TabsTrigger
              key={tab.value}
              value={tab.value}
              disabled={tab.disabled}
              id={triggerId(tab.value)}
              aria-controls={panelId(tab.value)}
              className="h-auto min-h-12 flex-1 justify-start rounded-none px-3 py-2.5 text-left after:hidden sm:flex-none sm:px-5"
            >
              {tab.label}
              {tab.value === current.value && (
                <motion.span
                  aria-hidden="true"
                  layoutId="sliding-tab-indicator"
                  transition={reducedMotion ? { duration: 0 } : indicatorSpring}
                  className="pointer-events-none absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-workspace-accent"
                />
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </LayoutGroup>

      <div className="relative overflow-x-clip">
        <AnimatePresence mode="popLayout" initial={false} custom={direction}>
          <motion.div
            key={current.value}
            id={panelId(current.value)}
            role="tabpanel"
            aria-labelledby={triggerId(current.value)}
            tabIndex={0}
            custom={direction}
            // Reduced motion swaps the panel at once: no enter or exit to wait for.
            {...(reducedMotion
              ? {}
              : {
                  variants: panelVariants,
                  initial: "enter",
                  animate: "center",
                  exit: "exit",
                })}
            className={cn(
              "outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              panelClassName,
            )}
          >
            {current.content}
          </motion.div>
        </AnimatePresence>
      </div>
    </Tabs>
  );
}
