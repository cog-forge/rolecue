"use client";

import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import {
  AnimatePresence,
  LayoutGroup,
  MotionConfig,
  motion,
} from "motion/react";
import { MOTION_FAST } from "@/components/motion";
import { X } from "lucide-react";
import { UserAvatar } from "@/components/account/user-avatar";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Single-choice filter chips. Arrow keys move the choice, as a radio group does. */
export function FilterChips<T extends string>({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  /** `dot` is the colour of the state, for parts that stand for one. */
  options: { id: T; label: string; dot?: string }[];
  value: T;
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const groupId = useId();
  const refs = useRef(new Map<T, HTMLButtonElement>());
  const move = (event: KeyboardEvent<HTMLButtonElement>, id: T) => {
    const step =
      event.key === "ArrowLeft" || event.key === "ArrowUp"
        ? -1
        : event.key === "ArrowRight" || event.key === "ArrowDown"
          ? 1
          : 0;
    if (!step) return;
    event.preventDefault();
    const index = options.findIndex((option) => option.id === id);
    const next = options[(index + step + options.length) % options.length];
    onChange(next.id);
    refs.current.get(next.id)?.focus();
  };
  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup id={groupId}>
        <div
          role="radiogroup"
          aria-label={label}
          className="flex flex-wrap items-center gap-1.5"
        >
          {options.map((option) => {
            const active = option.id === value;
            return (
              <motion.button
                key={option.id}
                ref={(node) => {
                  if (node) refs.current.set(option.id, node);
                  else refs.current.delete(option.id);
                }}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                disabled={disabled}
                whileTap={disabled ? undefined : { scale: 0.96 }}
                onClick={() => onChange(option.id)}
                onKeyDown={(event) => move(event, option.id)}
                className={cn(
                  "relative isolate inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors duration-(--duration-quick) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60",
                  active
                    ? "border-brand-primary/40 text-brand-secondary-foreground"
                    : "border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                )}
              >
                {active && (
                  <motion.span
                    aria-hidden="true"
                    layoutId="filter-chip-active"
                    transition={{
                      type: "spring",
                      stiffness: 520,
                      damping: 40,
                      mass: 0.85,
                    }}
                    className="pointer-events-none absolute inset-0 -z-10 rounded-full bg-brand-secondary/60"
                  />
                )}
                {option.dot && (
                  <span
                    aria-hidden
                    className={cn("size-2 shrink-0 rounded-full", option.dot)}
                  />
                )}
                {option.label}
              </motion.button>
            );
          })}
        </div>
      </LayoutGroup>
    </MotionConfig>
  );
}

export type FilterPillItem = {
  id: string;
  label: string;
  removeLabel: string;
  onRemove: () => void;
};

/** The filters in force, each removable. Renders nothing while there are none. */
export function FilterPills({ items }: { items: FilterPillItem[] }) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="flex flex-wrap items-center gap-1.5 empty:hidden">
        <AnimatePresence mode="popLayout" initial={false}>
          {items.map((item) => (
            <motion.span
              key={item.id}
              layout
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.88 }}
              transition={MOTION_FAST}
              className="inline-flex h-9 max-w-full items-center gap-1 rounded-full border border-primary/30 bg-primary/10 pr-1 pl-3.5 text-xs font-medium text-brand-primary-ink"
            >
              <span className="truncate">{item.label}</span>
              <motion.button
                type="button"
                aria-label={item.removeLabel}
                whileTap={{ scale: 0.88 }}
                onClick={item.onRemove}
                className="grid size-7 cursor-pointer place-items-center rounded-full transition-colors hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <X className="size-3.5" aria-hidden />
              </motion.button>
            </motion.span>
          ))}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}

/**
 * A person as an avatar, a name and a secondary line. With `onFilter` the name becomes a button that
 * narrows the list to this person; its label must contain the visible name.
 */
export function PersonCell({
  id,
  name,
  subtitle,
  image,
  filterLabel,
  onFilter,
}: {
  id?: string;
  name: string;
  subtitle?: string | null;
  image?: string | null;
  filterLabel?: string;
  onFilter?: () => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <UserAvatar id={id} name={name} image={image} className="size-9" />
      <div className="flex min-w-0 max-w-64 flex-col">
        {onFilter ? (
          <button
            type="button"
            title={filterLabel}
            aria-label={filterLabel}
            onClick={onFilter}
            className="cursor-pointer truncate rounded-sm text-left font-medium underline-offset-4 transition-colors hover:text-brand-primary-ink hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {name}
          </button>
        ) : (
          <span className="truncate font-medium">{name}</span>
        )}
        {subtitle && (
          <span className="truncate text-xs text-muted-foreground">
            {subtitle}
          </span>
        )}
      </div>
    </div>
  );
}

/** A state shown as a dot and a word, never as colour alone. */
export function StatusBadge({
  tone,
  children,
}: {
  tone: "positive" | "neutral" | "outline" | "info" | "violet" | "warning";
  children: ReactNode;
}) {
  // Each tone has its own hue so two states are never told apart by shape alone.
  const hue: Record<string, string> = {
    info: "border-transparent bg-tone-sky-soft text-tone-sky", // gate-ignore: semantic status hue (UI-RULES §1b)
    violet: "border-transparent bg-tone-lilac-soft text-tone-lilac", // gate-ignore: semantic status hue (UI-RULES §1b)
    warning: "border-transparent bg-tone-sun-soft text-tone-sun", // gate-ignore: semantic status hue (UI-RULES §1b)
  };
  if (tone in hue)
    return (
      <Badge variant="secondary" className={`h-6 gap-1.5 px-2.5 ${hue[tone]}`}>
        <span aria-hidden className="size-1.5 rounded-full bg-current/70" />
        {children}
      </Badge>
    );
  return (
    <Badge
      variant={
        tone === "positive"
          ? "positive"
          : tone === "outline"
            ? "outline"
            : "secondary"
      }
      className="h-6 gap-1.5 px-2.5"
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current/70" />
      {children}
    </Badge>
  );
}
