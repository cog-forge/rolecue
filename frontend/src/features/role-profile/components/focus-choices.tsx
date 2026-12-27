"use client";

import { useState } from "react";
import { Target } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isFocused, toggleFocus } from "../lib/focus-note";

// Few enough to read at a glance; the rest wait behind "Show all".
const SHOWN = 10;

/** The skills of this role as buttons: the ones pressed get the most practice. They write one line of the note. */
export function FocusChoices({
  names,
  note,
  onChange,
}: {
  names: readonly string[];
  note: string;
  onChange: (note: string) => void;
}) {
  const t = useTranslations("candidate.roleProfiles.review");
  const [all, setAll] = useState(false);
  // A comma separates the skills of the line, so a name that has one cannot be a choice.
  const choices = [...new Set(names)].filter(
    (name) => name && !name.includes(","),
  );
  // A chosen skill stays in sight even when the list is folded.
  const shown = all
    ? choices
    : choices.filter((name, index) => index < SHOWN || isFocused(note, name));
  if (!choices.length) return null;
  return (
    <div
      role="group"
      aria-label={t("focusLabel")}
      className="flex flex-wrap items-center gap-2"
    >
      {shown.map((name) => {
        const on = isFocused(note, name);
        return (
          <button
            key={name}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(toggleFocus(note, name, t("focusPrefix")))}
            className={cn(
              "inline-flex min-h-9 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors duration-(--duration-quick) outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
              on
                ? "border-brand-primary/40 bg-brand-secondary text-brand-secondary-foreground"
                : "bg-card text-muted-foreground hover:border-brand-primary/40 hover:text-foreground",
            )}
          >
            {on && <Target className="size-3.5 shrink-0" aria-hidden />}
            <span className="truncate">{name}</span>
          </button>
        );
      })}
      {choices.length > shown.length && (
        <Button
          type="button"
          variant="ghost"
          className="h-9 px-3 text-brand-primary-ink"
          onClick={() => setAll(true)}
        >
          {t("focusMore", { count: choices.length - shown.length })}
        </Button>
      )}
    </div>
  );
}
