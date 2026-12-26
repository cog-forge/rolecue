"use client";

import {
  useEffect,
  useEffectEvent,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { ArrowUpDown, ChevronDown, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

/** How long typing rests before the results follow it. */
export const SEARCH_DELAY_MS = 400;

const pill =
  "h-11 w-full cursor-pointer rounded-full bg-card px-4 text-sm font-medium shadow-none hover:bg-muted data-[size=default]:h-11 sm:w-auto";
// A filter in force is the chip itself: tinted, with its own way out. Nothing else on the page has to move.
const pillActive =
  "border-brand-primary/40 bg-brand-secondary/60 pr-12 text-brand-secondary-foreground hover:bg-brand-secondary [&>svg:last-child]:hidden";

type SearchProps = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  maxLength?: number;
  disabled?: boolean;
  /** Shown under the bar; it also marks the field invalid. */
  error?: string;
};

type SortProps = {
  label: string;
  value: string;
  /** Turn an order off while it means nothing, with a label that says what it needs. */
  options: readonly { value: string; label: string; disabled?: boolean }[];
  onChange: (value: string) => void;
};

/**
 * The one filter bar of every list. Search first, then the filters, then the list's own actions on the far side; under them
 * how many results there are, "clear", and the order of the list. A filter in force turns into a chip in place.
 */
export function FilterBar({
  label,
  segments,
  search,
  searchRef,
  field,
  children,
  actions,
  count,
  onClear,
  sort,
  className,
}: {
  /** Names the search region. */
  label: string;
  /** The main split of the list as chips (`FilterChips`), when it has at most about six parts. */
  segments?: ReactNode;
  search?: SearchProps;
  searchRef?: Ref<HTMLInputElement>;
  /** A second text field, beside the search, such as a place. */
  field?: ReactNode;
  /** `FilterSelect`, `FilterMenu` or a field of the same height. */
  children?: ReactNode;
  actions?: ReactNode;
  /** What the filters found. Pass null while it is unknown, so the row keeps its height. */
  count?: ReactNode;
  /** Only when a filter is in force. */
  onClear?: () => void;
  sort?: SortProps;
  className?: string;
}) {
  const t = useTranslations("common.filters");
  const fields = Boolean(search || children);
  const errorId = search?.error ? `${search.id ?? "filter"}-error` : undefined;
  return (
    <div
      role="search"
      aria-label={label}
      data-slot="filter-bar"
      className={cn("w-full min-w-0 space-y-3", className)}
    >
      {segments && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {segments}
          {!fields && actions}
        </div>
      )}
      {(fields || (!segments && actions)) && (
        <div className="flex flex-wrap items-center gap-2">
          {search && (
            <InputGroup className="h-11 w-full rounded-full bg-card px-1 sm:max-w-md sm:min-w-56 sm:flex-1">
              <InputGroupAddon>
                <Search aria-hidden />
              </InputGroupAddon>
              <InputGroupInput
                id={search.id}
                ref={searchRef}
                type="search"
                aria-label={search.label}
                placeholder={search.placeholder}
                maxLength={search.maxLength}
                disabled={search.disabled}
                value={search.value}
                aria-invalid={Boolean(search.error) || undefined}
                aria-describedby={errorId}
                onChange={(event) => search.onChange(event.target.value)}
              />
            </InputGroup>
          )}
          {field && <div className="w-full sm:w-52">{field}</div>}
          {children && (
            <div className="grid w-full grid-cols-2 gap-2 *:only:col-span-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
              {children}
            </div>
          )}
          {actions && (
            <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
              {actions}
            </div>
          )}
        </div>
      )}
      {search?.error && (
        <p id={errorId} role="alert" className="text-xs text-destructive">
          {search.error}
        </p>
      )}
      {(count !== undefined || sort) && (
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <p
              aria-live="polite"
              className="font-heading text-lg leading-tight font-bold tabular-nums"
            >
              {count}
            </p>
            {onClear && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClear}
                className="h-9 px-3 text-brand-primary-ink hover:text-brand-primary-ink"
              >
                <X className="size-3.5" aria-hidden />
                {t("clear")}
              </Button>
            )}
          </div>
          {sort && (
            <Select value={sort.value} onValueChange={sort.onChange}>
              <SelectTrigger
                aria-label={sort.label}
                className={cn(pill, "w-auto max-w-full gap-2")}
              >
                <ArrowUpDown
                  className="size-4 text-muted-foreground"
                  aria-hidden
                />
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                {sort.options.map((option) => (
                  <SelectItem
                    key={option.value}
                    value={option.value}
                    disabled={option.disabled}
                    className="data-disabled:opacity-70"
                  >
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}
    </div>
  );
}

/** Takes a filter back off, from inside its own pill. */
export function ClearFilter({
  name,
  onClear,
}: {
  name: string;
  onClear: () => void;
}) {
  const t = useTranslations("common.filters");
  const label = t("remove", { name });
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClear}
      className="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full text-brand-secondary-foreground transition-colors duration-(--duration-quick) outline-none hover:bg-brand-primary/15 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <X className="size-4" aria-hidden />
    </button>
  );
}

/** One choice out of a list. `rest` is the value that means "no filter"; it reads as the name of the filter. */
export function FilterSelect<T extends string>({
  label,
  value,
  rest,
  options,
  disabled,
  onChange,
  className,
}: {
  label: string;
  value: T;
  rest: T;
  options: readonly { value: T; label: string }[];
  disabled?: boolean;
  onChange: (value: T) => void;
  className?: string;
}) {
  const active = value !== rest;
  return (
    <div className={cn("relative min-w-0", className)}>
      <Select
        value={value}
        disabled={disabled}
        onValueChange={(next) => onChange(next as T)}
      >
        <SelectTrigger
          aria-label={label}
          className={cn(pill, "sm:max-w-72", active && pillActive)}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" align="start">
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {active && !disabled && (
        <ClearFilter
          name={options.find((option) => option.value === value)?.label ?? ""}
          onClear={() => onChange(rest)}
        />
      )}
    </div>
  );
}

/** Several choices at once. The pill names the first choice and counts the others. */
export function FilterMenu<T extends string>({
  label,
  values,
  options,
  onChange,
}: {
  label: string;
  values: readonly T[];
  options: readonly { value: T; label: string; content?: ReactNode }[];
  onChange: (values: T[]) => void;
}) {
  const active = values.length > 0;
  const first = options.find((option) => values.includes(option.value));
  return (
    <div className="relative min-w-0">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label={
              active && first
                ? `${label}: ${options
                    .filter((option) => values.includes(option.value))
                    .map((option) => option.label)
                    .join(", ")}`
                : label
            }
            className={cn(
              pill,
              "justify-between gap-2",
              active && cn(pillActive, "border"),
            )}
          >
            <span className="truncate">{first?.label ?? label}</span>
            {values.length > 1 && (
              <span className="rounded-full bg-brand-primary px-1.5 text-xs leading-5 font-semibold text-brand-primary-foreground tabular-nums">
                +{values.length - 1}
              </span>
            )}
            <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-56">
          {options.map((option) => (
            <DropdownMenuCheckboxItem
              key={option.value}
              checked={values.includes(option.value)}
              onCheckedChange={() =>
                onChange(
                  options
                    .map((item) => item.value)
                    .filter((value) =>
                      value === option.value
                        ? !values.includes(value)
                        : values.includes(value),
                    ),
                )
              }
              // Stay open, so several can be ticked in one go.
              onSelect={(event) => event.preventDefault()}
              className="cursor-pointer py-2"
            >
              {option.content ?? option.label}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {active && <ClearFilter name={label} onClear={() => onChange([])} />}
    </div>
  );
}

/**
 * Typing that the list follows after a short rest. `applied` is the value in force (usually from the address): the field
 * takes it over when something else changes it, such as Back or "Clear filters", but not while it is only catching up.
 */
export function useTypedFilter(
  applied: string,
  apply: (value: string) => void,
  accepts: (value: string) => boolean = () => true,
) {
  const [text, setText] = useState(applied);
  const [seen, setSeen] = useState(applied);
  const [sent, setSent] = useState(applied);
  if (seen !== applied) {
    setSeen(applied);
    if (applied !== sent) {
      setSent(applied);
      setText(applied);
    }
  }
  const typed = text.trim();
  const waiting = typed !== sent && accepts(typed);
  const commit = useEffectEvent(() => {
    setSent(typed);
    apply(typed);
  });
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(commit, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [waiting, typed]);
  return [text, setText] as const;
}
