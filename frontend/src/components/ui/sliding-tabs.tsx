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
  // The panel of this tab. Leave it out and pass children to SlidingTabs when every tab shows the same
  // thing (a filter), or leave both out for a bare tab list that only drives state elsewhere.
  content?: React.ReactNode;
  disabled?: boolean;
};

// "line" is an underline that slides under the active tab. "pill" is the segmented control: a raised
// pill that slides behind the active tab on a muted track.
export type SlidingTabsVariant = "line" | "pill";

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
  variant = "line",
  className,
  listClassName,
  triggerClassName,
  panelClassName,
  children,
  actions,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
}: {
  tabs: SlidingTab[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  variant?: SlidingTabsVariant;
  className?: string;
  listClassName?: string;
  triggerClassName?: string;
  panelClassName?: string;
  // The panel of whichever tab is active, for tabs that do not carry their own content.
  children?: React.ReactNode;
  // Controls that share the tab row (line variant), such as export or refresh. On a narrow row they
  // wrap above the tabs; the row's bottom border runs under both.
  actions?: React.ReactNode;
  "aria-label"?: string;
  "aria-describedby"?: string;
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
  const panel = current.content ?? children;
  const hasPanel = panel !== undefined && panel !== null;
  const pill = variant === "pill";
  return (
    <Tabs
      value={active}
      onValueChange={change}
      className={cn("gap-4", className)}
    >
      <LayoutGroup id={baseId}>
        {/* A div, not a fragment, so the row can lay out the tabs and the actions side by side. */}
        <TabRow actions={actions}>
          <TabsList
            variant={pill ? "default" : "line"}
            aria-label={ariaLabel}
            aria-describedby={ariaDescribedBy}
            className={cn(
              "group-data-horizontal/tabs:h-auto",
              // Narrow screens wrap the tabs onto a second row instead of pushing the page sideways.
              pill
                ? "h-auto max-w-full flex-wrap"
                : "h-auto w-full items-stretch justify-start gap-1 border-b p-0 max-sm:flex-wrap",
              actions != null && !pill && "flex-auto border-b-0",
              listClassName,
            )}
          >
            {tabs.map((tab) => (
              <TabsTrigger
                key={tab.value}
                value={tab.value}
                disabled={tab.disabled}
                id={triggerId(tab.value)}
                aria-controls={hasPanel ? panelId(tab.value) : undefined}
                className={cn(
                  pill
                    ? "isolate data-active:bg-transparent data-active:shadow-none dark:data-active:border-transparent dark:data-active:bg-transparent"
                    : "h-auto min-h-12 flex-1 justify-start rounded-none px-3 py-2.5 text-left after:hidden sm:flex-none sm:px-5",
                  triggerClassName,
                )}
              >
                {tab.label}
                {tab.value === current.value && (
                  <motion.span
                    aria-hidden="true"
                    layoutId="sliding-tab-indicator"
                    transition={
                      reducedMotion ? { duration: 0 } : indicatorSpring
                    }
                    className={
                      pill
                        ? "pointer-events-none absolute inset-0 -z-10 rounded-md border border-transparent bg-background shadow-sm dark:border-input dark:bg-input/30"
                        : "pointer-events-none absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-workspace-accent"
                    }
                  />
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </TabRow>
      </LayoutGroup>

      {hasPanel && (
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
              {panel}
            </motion.div>
          </AnimatePresence>
        </div>
      )}
    </Tabs>
  );
}

function TabRow({
  actions,
  children,
}: {
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  if (actions == null) return children;
  return (
    // Wraps only when the tabs and the actions do not fit side by side; wrap-reverse puts the
    // actions on the line above the tabs. With wrap-reverse, items-start aligns to the bottom, so the
    // tabs always sit on the shared bottom border.
    <div className="flex flex-wrap-reverse items-start gap-x-4 gap-y-3 border-b">
      {children}
      <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2 pb-1">
        {actions}
      </div>
    </div>
  );
}
