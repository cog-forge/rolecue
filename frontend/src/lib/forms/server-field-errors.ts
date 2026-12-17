import { isAxiosError } from "axios";
import type { FieldPath, FieldValues, UseFormSetError } from "react-hook-form";
import {
  isApiErrorCode,
  isNonSpecificCode,
  type ErrorTranslator,
} from "@/lib/i18n/api-errors";

// Turns a failed API call into messages for the form fields it names, so a form shows the problem
// under the field instead of a generic banner. The API has no single validation shape yet, so a
// field comes from either place:
//  1. `error.details.field` (+ optional `index`, `reason`), like JOB_POSTING_INPUT_INVALID;
//  2. the code itself, when a code names exactly one field (below).
// No field found means an empty list: the caller keeps showing its banner.

type Envelope = {
  error?: { code?: unknown; message?: unknown; details?: unknown };
};

// API field names (JSON names), not form names: a form renames them with `name`.
const codeFields: Readonly<Record<string, string>> = {
  QUESTION_CONTENT_LENGTH: "content",
  CORE_QUESTION_DUPLICATE: "content",
  QUESTION_TOPIC_NAME_LENGTH: "name",
  QUESTION_BANK_LABEL_EXISTS: "name",
  JOB_POSTING_INTERVIEW_DURATION: "interview_duration",
  JOB_POSTING_SALARY_ORDER: "salary_max",
  JD_TOO_SHORT: "raw_text",
  JD_TOO_LONG: "raw_text",
  INVALID_JD_INPUT: "raw_text",
};

export type ServerFieldIssue = {
  // The API's name for the field; may be a dotted path.
  field: string;
  // Position in a list field such as the requirements, when the API says which one.
  index: number | null;
  code: string | null;
  reason: string | null;
  // The backend's English text: only shown for a code the catalog does not know.
  message: string | null;
};

export type FieldMessage = { name: string; message: string };

export function readFieldIssues(error: unknown): ServerFieldIssue[] {
  if (!isAxiosError<Envelope>(error)) return [];
  const body = error.response?.data?.error;
  const code = typeof body?.code === "string" ? body.code : null;
  const details =
    typeof body?.details === "object" && body.details !== null
      ? (body.details as Record<string, unknown>)
      : {};
  const named =
    typeof details.field === "string" && details.field !== ""
      ? details.field
      : null;
  const implied =
    code && Object.hasOwn(codeFields, code) ? codeFields[code] : null;
  const field = named ?? implied;
  if (!field) return [];
  return [
    {
      field,
      index:
        typeof details.index === "number" && Number.isInteger(details.index)
          ? details.index
          : null,
      code,
      reason: typeof details.reason === "string" ? details.reason : null,
      message: typeof body?.message === "string" ? body.message : null,
    },
  ];
}

export type FieldMessageOptions = {
  // The form's name for the field, or null when the form has no such field.
  // Default: the API name, with `.index` appended for a list item.
  name?: (issue: ServerFieldIssue) => string | null;
  // The form's own wording for an issue (by its `reason`), before the catalog.
  reason?: (issue: ServerFieldIssue) => string | undefined;
};

function defaultName(issue: ServerFieldIssue) {
  return issue.index === null ? issue.field : `${issue.field}.${issue.index}`;
}

// Readable text by stable code (never the raw code or snake_case); an unknown code keeps the server's message.
export function fieldMessages(
  t: ErrorTranslator,
  error: unknown,
  options: FieldMessageOptions = {},
): FieldMessage[] {
  const out: FieldMessage[] = [];
  for (const issue of readFieldIssues(error)) {
    const name = options.name ? options.name(issue) : defaultName(issue);
    if (!name) continue;
    const own = options.reason?.(issue);
    // "Some of the information isn't valid" says nothing under a field: the server's line does.
    const catalog =
      issue.code &&
      isApiErrorCode(issue.code) &&
      !(isNonSpecificCode(issue.code) && issue.message)
        ? t(`api.${issue.code}`)
        : undefined;
    out.push({
      name,
      message: own ?? catalog ?? issue.message ?? t("generic"),
    });
  }
  return out;
}

// React Hook Form: one setError per message, focus on the first. Returns whether any field took it.
export function applyFieldMessages<T extends FieldValues>(
  setError: UseFormSetError<T>,
  messages: readonly FieldMessage[],
): boolean {
  messages.forEach(({ name, message }, index) =>
    setError(
      name as FieldPath<T>,
      { type: "server", message },
      { shouldFocus: index === 0 },
    ),
  );
  return messages.length > 0;
}

// Brings the first invalid field (or its message) into view and moves focus to it.
export function scrollToFirstFieldError(root: HTMLElement | null) {
  if (!root) return;
  requestAnimationFrame(() => {
    const target = root.querySelector<HTMLElement>(
      '[aria-invalid="true"], [role="alert"]',
    );
    if (!target) return;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView?.({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
    });
    if (target.getAttribute("aria-invalid") === "true") {
      target.focus?.({ preventScroll: true });
      return;
    }
    const fieldId = target.id.replace(/-error$/, "");
    if (fieldId && fieldId !== target.id) {
      const controlEl = root.querySelector<HTMLElement>(
        `#${CSS.escape(fieldId)}`,
      );
      controlEl?.focus?.({ preventScroll: true });
    }
  });
}
