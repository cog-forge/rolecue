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
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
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
  className?: string;
};

type SortProps = {
  label: string;
  value: string;
  /** Turn an order off while it means nothing, with a label that says what it needs. */
  options: readonly { value: string; label: string; disabled?: boolean }[];
  onChange: (value: string) => void;
};

/**
 * The one filter bar of every list. Search and secondary filters sit on top when present; below them (or as the only row)
 * sits the list header: status/category dropdown first, then the result count and "clear", and sort/actions on the far right.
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
  /** The main split of the list (typically `FilterDropdown`), shown at the start of the list header row. */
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
  const fields = Boolean(search || field || children);
  const headerRow = Boolean(
    segments || count !== undefined || sort || (!fields && actions),
  );
  const errorId = search?.error ? `${search.id ?? "filter"}-error` : undefined;
  return (
    <div
      role="search"
      aria-label={label}
      data-slot="filter-bar"
      className={cn("w-full min-w-0 space-y-3", className)}
    >
      {fields && (
        <div className="flex flex-wrap items-center gap-2">
          {search && (
            <InputGroup
              className={cn(
                "h-11 w-full rounded-full bg-card px-1 sm:max-w-md sm:min-w-56 sm:flex-1",
                search.className,
              )}
            >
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
      {headerRow && (
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            {segments}
            {count !== undefined && (
              <p
                aria-live="polite"
                className="font-heading text-lg leading-tight font-bold tabular-nums"
              >
                {count}
              </p>
            )}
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
          {(sort || (!fields && actions)) && (
            <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
              {!fields && actions}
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
      )}
    </div>
  );
}

export type FilterDropdownOption<T extends string = string> = {
  id: T;
  label: string;
  /** Optional colour dot class (e.g. `bg-tone-mint`), shown on the button and in the menu. */
  dot?: string;
};

/**
 * Single-choice filter button that opens a dropdown menu. Shows the current choice (with its colour dot),
 * lists every option with its dot in the menu, and marks the selected one.
 */
export function FilterDropdown<T extends string>({
  label,
  options,
  value,
  rest,
  disabled,
  onChange,
  className,
}: {
  label: string;
  options: readonly FilterDropdownOption<T>[];
  value: T;
  /** Value that means "no filter" (e.g. `"all"`). When another choice is active, the button is tinted. */
  rest?: T;
  disabled?: boolean;
  onChange: (value: T) => void;
  className?: string;
}) {
  const selected = options.find((option) => option.id === value);
  const active = rest !== undefined && value !== rest;
  const hasDots = options.some((option) => Boolean(option.dot));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          aria-label={selected ? `${label}: ${selected.label}` : label}
          className={cn(
            "group/filter-dropdown",
            pill,
            "w-auto max-w-full justify-between gap-2 disabled:cursor-not-allowed disabled:opacity-60",
            active &&
              "border-brand-primary/40 bg-brand-secondary/60 text-brand-secondary-foreground hover:bg-brand-secondary",
            className,
          )}
        >
          {selected?.dot && (
            <span
              aria-hidden
              data-slot="status-dot"
              className={cn("size-2 shrink-0 rounded-full", selected.dot)}
            />
          )}
          <span className="truncate">{selected?.label ?? label}</span>
          <ChevronDown
            className="size-4 shrink-0 text-muted-foreground transition-transform duration-(--duration-fast) ease-(--ease-smooth-out) group-data-[state=open]/filter-dropdown:rotate-180 motion-reduce:transition-none"
            aria-hidden
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto min-w-52">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => onChange(next as T)}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.id}
              value={option.id}
              className="min-h-10 cursor-pointer gap-2 py-2 pr-9 pl-3"
            >
              {hasDots && (
                <span
                  aria-hidden
                  data-slot="status-dot"
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    option.dot ?? "bg-foreground/40",
                  )}
                />
              )}
              <span className="truncate">{option.label}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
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
  /** `dot` is the colour class of a status, the same as on its badge in the list. */
  options: readonly { value: T; label: string; dot?: string }[];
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
              {option.dot ? (
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden
                    data-slot="status-dot"
                    className={cn("size-2 shrink-0 rounded-full", option.dot)}
                  />
                  {option.label}
                </span>
              ) : (
                option.label
              )}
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
