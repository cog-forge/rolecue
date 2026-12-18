import type { useTranslations } from "next-intl";
import errors from "./messages/en/errors.json";

export type ErrorTranslator = ReturnType<typeof useTranslations<"errors">>;

export type ApiErrorCode = keyof typeof errors.api;

export function isApiErrorCode(code: unknown): code is ApiErrorCode {
  return typeof code === "string" && Object.hasOwn(errors.api, code);
}

// Codes that say nothing about the action; a screen's own wording for the failure reads better.
const nonSpecificCodes = new Set<string>([
  "INTERNAL_ERROR",
  "VALIDATION_ERROR",
]);

export function isNonSpecificCode(code: string) {
  return nonSpecificCodes.has(code);
}
