"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FieldValues, UseFormSetError } from "react-hook-form";
import { useFieldMessages } from "@/lib/i18n/use-api-error-message";
import {
  allFieldsShown,
  applyFieldMessages,
  readFieldIssues,
  scrollToFirstFieldError,
  type FieldMessageOptions,
} from "./server-field-errors";

// Server field errors for a form that keeps its own state instead of React Hook Form.
// `capture(error)` stores the messages of the fields the API named and returns whether every one of
// them is shown under a field (when not, the caller shows its banner or toast, which names the rest). Returns `[attach, fieldErrors]`: put `ref={attach}` on the form (or its wrapper):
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
      // A field the form does not show must still reach the user: the caller's banner names it.
      return found.length > 0 && found.length === readFieldIssues(error).length;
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

// Server field errors for a React Hook Form form: sets each message on its field when `error` changes.
// Returns whether every refused field is shown there; when not, keep the form's banner, which names the rest.
// Pass `options` as a module-level constant (such as `onlyFields(...)`), so it does not change each render.
export function useFormServerErrors<T extends FieldValues>(
  setError: UseFormSetError<T>,
  error: unknown,
  options?: FieldMessageOptions,
) {
  const messages = useFieldMessages();
  const shown = useMemo(
    () => (error ? messages(error, options) : []),
    [error, messages, options],
  );
  useEffect(() => {
    applyFieldMessages(setError, shown);
  }, [shown, setError]);
  return allFieldsShown(error, shown);
}
