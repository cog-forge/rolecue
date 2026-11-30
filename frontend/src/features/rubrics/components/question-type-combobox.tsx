"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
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
import { cn } from "@/lib/utils";
import {
  humanizeQuestionType,
  isStarterQuestionType,
  slugifyQuestionType,
  starterQuestionTypes,
} from "../utils/question-types";

// What a rubric grades. The system's own types are suggested with a plain-language hint, and anything else
// typed becomes a new type of the Recruiter's own. The value stays the slug the API stores.
export function QuestionTypeCombobox({
  id,
  value,
  onChange,
  invalid,
  describedBy,
  disabled,
  className,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTranslations("admin.rubrics");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const label = (slug: string) =>
    isStarterQuestionType(slug)
      ? t(`types.${slug}.label`)
      : humanizeQuestionType(slug);
  const typed = slugifyQuestionType(query);
  const offerCustom = typed !== "" && !isStarterQuestionType(typed);
  const choose = (next: string) => {
    onChange(next);
    setQuery("");
    setOpen(false);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          disabled={disabled}
          className={cn(
            "h-11 w-full justify-between bg-background px-3 font-normal",
            !value && "text-muted-foreground",
            className,
          )}
        >
          <span className="truncate">
            {value ? label(value) : t("typePlaceholder")}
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
        <Command>
          <CommandInput
            placeholder={t("typeSearch")}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            <CommandEmpty>{t("typeEmpty")}</CommandEmpty>
            <CommandGroup heading={t("typeSuggested")}>
              {starterQuestionTypes.map((slug) => (
                <CommandItem
                  key={slug}
                  value={`${t(`types.${slug}.label`)} ${slug}`}
                  onSelect={() => choose(slug)}
                  className="items-start gap-2 py-2"
                >
                  <Check
                    aria-hidden
                    className={cn(
                      "mt-0.5 size-4 shrink-0",
                      value === slug ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">
                      {t(`types.${slug}.label`)}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {t(`types.${slug}.hint`)}
                    </span>
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
            {offerCustom && (
              // Both are forced: cmdk hides a group, and so its items, when nothing in it matches the search.
              <CommandGroup forceMount>
                <CommandItem
                  forceMount
                  value={`custom ${typed}`}
                  onSelect={() => choose(typed)}
                  className="gap-2 py-2"
                >
                  <Plus aria-hidden className="size-4 shrink-0" />
                  <span className="min-w-0 truncate">
                    {t("typeCustom", { name: humanizeQuestionType(typed) })}
                  </span>
                </CommandItem>
              </CommandGroup>
            )}
            {value && !isStarterQuestionType(value) && !offerCustom && (
              <CommandGroup heading={t("typeCurrent")}>
                <CommandItem
                  value={`current ${value}`}
                  onSelect={() => choose(value)}
                  className="gap-2 py-2"
                >
                  <Check aria-hidden className="size-4 shrink-0" />
                  <span className="truncate">
                    {humanizeQuestionType(value)}
                  </span>
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
