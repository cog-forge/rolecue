"use client";

import { useCallback, useEffect, useState } from "react";
import { useFieldMessages } from "@/lib/i18n/use-api-error-message";
import {
  scrollToFirstFieldError,
  type FieldMessageOptions,
} from "./server-field-errors";

// Server field errors for a form that keeps its own state instead of React Hook Form.
// `capture(error)` stores the messages of the fields the API named and returns whether it found any
// (when it did not, the caller shows its banner or toast). Returns `[attach, fieldErrors]`: put `ref={attach}` on the form (or its wrapper):
// the first invalid field gets focus and scroll. Link each message to its field with
// aria-invalid and aria-describedby.
export function useServerFieldErrors<
  T extends HTMLElement = HTMLFormElement,
>() {
  const messages = useFieldMessages();
  // A callback ref: the effect below re-runs when the form mounts, and no ref object is read in render.
  const [root, attach] = useState<T | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const capture = useCallback(
    (error: unknown, options?: FieldMessageOptions) => {
      const found = messages(error, options);
      setErrors(Object.fromEntries(found.map((m) => [m.name, m.message])));
      return found.length > 0;
    },
    [messages],
  );
  // An edit to a field retires its message; `clear()` drops them all (a new submit).
  const clear = useCallback((name?: string) => {
    setErrors((current) => {
      if (name === undefined) return Object.keys(current).length ? {} : current;
      if (!(name in current)) return current;
      return Object.fromEntries(
        Object.entries(current).filter(([key]) => key !== name),
      );
    });
  }, []);

  useEffect(() => {
    if (Object.keys(errors).length > 0) scrollToFirstFieldError(root);
  }, [errors, root]);

  return [attach, { errors, capture, clear }] as const;
}
