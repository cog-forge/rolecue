"use client";

import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { useFormatters } from "@/lib/i18n/use-formatters";
import {
  caretAfterGrouping,
  groupDigits,
  ungroupDigits,
} from "@/lib/salary/amount-input";

// An amount that is grouped while it is typed. `value` is the plain digits the form keeps and sends.
export function SalaryAmountInput({
  value,
  onValueChange,
  ...props
}: Omit<ComponentProps<typeof Input>, "value" | "onChange" | "type"> & {
  value: string;
  onValueChange: (value: string) => void;
}) {
  const { locale } = useFormatters();
  return (
    <Input
      {...props}
      inputMode="numeric"
      autoComplete="off"
      value={groupDigits(value, locale)}
      onChange={(event) => {
        const input = event.currentTarget;
        const typed = input.value;
        const next = ungroupDigits(typed);
        const shown = groupDigits(next, locale);
        if (shown !== typed) {
          const caret = caretAfterGrouping(
            typed,
            input.selectionStart ?? typed.length,
            shown,
            (event.nativeEvent as InputEvent).inputType ===
              "deleteContentForward",
          );
          // Written before React does: it finds the text already right, leaves it, and the caret stays.
          input.value = shown;
          input.setSelectionRange(caret, caret);
        }
        onValueChange(next);
      }}
    />
  );
}
