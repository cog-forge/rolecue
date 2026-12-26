"use client";

import { useState, type Ref } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { foldAccents } from "@/lib/text/fold-accents";
import { cn } from "@/lib/utils";

export type SearchSelectOption = {
  value: string;
  label: string;
  /** A short second fact shown after the label; it takes part in the search. */
  detail?: string;
  /** Like `detail`, but only in the list: the closed field shows the label alone. */
  note?: string;
  /** Other words that find the option. They are not shown. */
  keywords?: string;
  /** Stays in the list whatever is typed, for an "Other" choice. */
  alwaysShown?: boolean;
};

// A select for a long list: type to narrow it, then pick. Built on the popover and command primitives, so
// it is a combobox for assistive technology and the arrow keys, Enter and Escape work as in a Select.
export function SearchSelect({
  ref,
  id,
  value,
  onChange,
  onBlur,
  options,
  placeholder,
  searchPlaceholder,
  emptyText,
  invalid,
  describedBy,
  disabled,
  className,
}: {
  /** The closed field, so a form can focus it when it is invalid. */
  ref?: Ref<HTMLButtonElement>;
  id?: string;
  value: string | undefined;
  onChange: (value: string) => void;
  onBlur?: () => void;
  options: SearchSelectOption[];
  placeholder: string;
  searchPlaceholder: string;
  emptyText: string;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = options.find((option) => option.value === value);
  // Accents are ignored, so "da nang" finds "Đà Nẵng".
  const needle = foldAccents(query.trim());
  // Filtered here, not by cmdk: option values are IDs, which must not take part in the match.
  const shown = needle
    ? options.filter(
        (option) =>
          option.alwaysShown ||
          foldAccents(
            [option.label, option.detail, option.note, option.keywords].join(
              " ",
            ),
          ).includes(needle),
      )
    : options;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setQuery("");
          onBlur?.();
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          ref={ref}
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          disabled={disabled}
          className={cn(
            "h-11 w-full justify-between bg-background px-3 font-normal shadow-none",
            !selected && "text-muted-foreground",
            className,
          )}
        >
          <span className="truncate">
            {selected?.label ?? placeholder}
            {selected?.detail && (
              <span className="ml-1.5 text-muted-foreground">
                · {selected.detail}
              </span>
            )}
          </span>
          <ChevronsUpDown
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-72 p-0"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={searchPlaceholder}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {shown.length === 0 && <CommandEmpty>{emptyText}</CommandEmpty>}
            {shown.length > 0 && shown.every((o) => o.alwaysShown) && (
              <p
                role="status"
                className="px-3 pt-3 text-sm text-muted-foreground"
              >
                {emptyText}
              </p>
            )}
            <CommandGroup>
              {shown.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.value}
                  onSelect={() => {
                    onChange(option.value);
                    setOpen(false);
                    setQuery("");
                  }}
                  className="gap-2 py-2"
                >
                  <Check
                    aria-hidden
                    className={cn(
                      "size-4 shrink-0",
                      option.value === value ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <span className="max-w-[55%] shrink-0 truncate">
                    {option.label}
                  </span>
                  {(option.detail ?? option.note) && (
                    <span
                      className="ml-auto min-w-0 truncate text-xs text-muted-foreground"
                      title={option.detail ?? option.note}
                    >
                      {option.detail ?? option.note}
                    </span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
