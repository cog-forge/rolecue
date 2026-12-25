import { isAxiosError } from "axios";
import type { FieldPath, FieldValues, UseFormSetError } from "react-hook-form";
import {
  isApiErrorCode,
  isNonSpecificCode,
  type ErrorTranslator,
} from "@/lib/i18n/api-error-codes";
import errorCatalog from "@/lib/i18n/messages/en/errors.json";

const fieldLabels = errorCatalog.fieldLabel;

// Turns a failed API call into messages for the form fields it names, so a form shows the problem
// under the field instead of a generic banner. A field comes from, in order:
//  1. `error.details.fields`: every refused field `{ field, index?, reason, params? }` (the shared shape);
//  2. `error.details.field` (+ optional `index`, `reason`), from an API that names one field;
//  3. the code itself, when a code names exactly one field (below).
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
  JOB_POSTING_EARLY_STOP_RUN: "early_stop_run",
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
  // Why the field was refused (`too_long`, `required`…): picks the translated message.
  reason: string | null;
  // Numbers for the message, such as `{ max: 1000 }`.
  params: Record<string, number>;
  // The backend's English text: only shown when neither the code nor the reason is known.
  message: string | null;
};

export type FieldMessage = { name: string; message: string };

type Raw = Record<string, unknown>;

const isRecord = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readIndex(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function readParams(value: unknown) {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, number] =>
        typeof entry[1] === "number" && Number.isFinite(entry[1]),
    ),
  );
}

function readIssue(
  raw: Raw,
  code: string | null,
  message: string | null,
): ServerFieldIssue | null {
  if (typeof raw.field !== "string" || raw.field === "") return null;
  return {
    field: raw.field,
    index: readIndex(raw.index),
    code,
    reason:
      typeof raw.reason === "string" && raw.reason !== "" ? raw.reason : null,
    params: readParams(raw.params),
    message,
  };
}

export function readFieldIssues(error: unknown): ServerFieldIssue[] {
  if (!isAxiosError<Envelope>(error)) return [];
  const body = error.response?.data?.error;
  const code = typeof body?.code === "string" ? body.code : null;
  const message = typeof body?.message === "string" ? body.message : null;
  const details = isRecord(body?.details) ? body.details : {};
  if (Array.isArray(details.fields)) {
    const listed = details.fields
      .filter(isRecord)
      .map((raw) => readIssue(raw, code, message))
      .filter((issue): issue is ServerFieldIssue => issue !== null);
    if (listed.length > 0) return listed;
  }
  const named = readIssue(details, code, message);
  if (named) return [named];
  const implied =
    code && Object.hasOwn(codeFields, code) ? codeFields[code] : null;
  return implied
    ? [
        {
          field: implied,
          index: null,
          code,
          reason: null,
          params: {},
          message,
        },
      ]
    : [];
}

export type FieldMessageOptions = {
  // The form's name for the field, or null when the form has no such field.
  // Default: the API name, with `.index` appended for a list item.
  name?: (issue: ServerFieldIssue) => string | null;
  // The form's own wording for an issue (by its `reason`), before the catalog.
  reason?: (issue: ServerFieldIssue) => string | undefined;
};

// Options for a form that shows only some fields, under their API names: any other field stays
// unplaced, so the caller's banner or toast names it.
export function onlyFields(...names: string[]): FieldMessageOptions {
  const shown = new Set(names);
  return { name: ({ field }) => (shown.has(field) ? field : null) };
}

// The API name of a list item's property is the list and the property ("requirements.name" at index 2);
// the form's name puts the index after the list: "requirements.2.name".
export function defaultFieldName(issue: ServerFieldIssue) {
  if (issue.index === null) return issue.field;
  const [list, ...property] = issue.field.split(".");
  return [list, issue.index, ...property].join(".");
}

type FieldKey = keyof typeof errorCatalog.field;
type ReasonEntry = {
  key: FieldKey;
  // The numbers the message needs, and the wording used when one is missing.
  params?: readonly string[];
  plain?: FieldKey;
};

// Catalog keys (errors.field.*) by API reason.
const reasonKeys: Readonly<Record<string, ReasonEntry>> = {
  required: { key: "required" },
  too_short: { key: "tooShort", params: ["min"], plain: "tooShortPlain" },
  too_long: { key: "tooLong", params: ["max"], plain: "tooLongPlain" },
  too_few: { key: "tooFew", params: ["min"], plain: "tooFewPlain" },
  too_large: { key: "tooLarge", params: ["max_mb"], plain: "tooLargePlain" },
  too_many: { key: "tooMany", params: ["max"], plain: "tooManyPlain" },
  out_of_range: {
    key: "outOfRange",
    params: ["min", "max"],
    plain: "outOfRangePlain",
  },
  invalid: { key: "invalid" },
  duplicate: { key: "duplicate" },
  unsafe: { key: "unsafe" },
  injection: { key: "unsafe" },
  not_found: { key: "notFound" },
  unavailable: { key: "unavailable" },
  no_letter: { key: "noLetter" },
  repeated: { key: "repeated" },
  contact: { key: "contact" },
  soft_skill: { key: "softSkill" },
  https_url: { key: "httpsUrl" },
  not_above_current: {
    key: "notAboveCurrent",
    params: ["current"],
    plain: "notAboveCurrentPlain",
  },
};

// The translated line for an issue's reason, or undefined for a reason this client does not know.
export function reasonMessage(t: ErrorTranslator, issue: ServerFieldIssue) {
  const entry =
    issue.reason && Object.hasOwn(reasonKeys, issue.reason)
      ? reasonKeys[issue.reason]
      : undefined;
  if (!entry) return undefined;
  const complete = (entry.params ?? []).every((p) => p in issue.params);
  if (!complete && entry.plain) return t(`field.${entry.plain}`);
  return t(`field.${entry.key}`, issue.params);
}

// The message for one issue: the form's own wording, then a specific code, then the reason, then the
// server's line; never the raw code or snake_case.
export function issueMessage(
  t: ErrorTranslator,
  issue: ServerFieldIssue,
  own?: string,
) {
  // "Some of the information isn't valid" says nothing under a field: the reason or server's line does.
  const catalog =
    issue.code && isApiErrorCode(issue.code) && !isNonSpecificCode(issue.code)
      ? t(`api.${issue.code}`)
      : undefined;
  return (
    own ??
    catalog ??
    reasonMessage(t, issue) ??
    issue.message ??
    (issue.code && isApiErrorCode(issue.code)
      ? t(`api.${issue.code}`)
      : t("generic"))
  );
}

// Readable text by stable code or reason; an unknown code and reason keep the server's message.
export function fieldMessages(
  t: ErrorTranslator,
  error: unknown,
  options: FieldMessageOptions = {},
): FieldMessage[] {
  const out: FieldMessage[] = [];
  for (const issue of readFieldIssues(error)) {
    const name = options.name ? options.name(issue) : defaultFieldName(issue);
    if (!name) continue;
    out.push({
      name,
      message: issueMessage(t, issue, options.reason?.(issue)),
    });
  }
  return out;
}

// Whether every field the error names is shown under a form field. When not (or when it names none), keep
// the banner: its text (apiErrorMessage) names the fields left over.
export function allFieldsShown(error: unknown, shown: readonly FieldMessage[]) {
  return shown.length > 0 && shown.length === readFieldIssues(error).length;
}

// One line naming every refused field, for a banner or toast when the form cannot show them under its
// fields: "Title: Use at most 200 characters." Empty when the error names no field.
export function fieldSummary(t: ErrorTranslator, error: unknown) {
  return readFieldIssues(error)
    .map((issue) => {
      const message = issueMessage(t, issue);
      const label = fieldLabel(t, issue.field);
      return label ? t("fieldSummary", { field: label, message }) : message;
    })
    .join(" ");
}

// errors.fieldLabel.<camelCaseApiName>; a field without a label is named by its message alone.
function fieldLabel(t: ErrorTranslator, field: string) {
  const key = field
    .split(".")
    .at(-1)
    ?.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
  return key && Object.hasOwn(fieldLabels, key)
    ? t(`fieldLabel.${key as keyof typeof fieldLabels}`)
    : null;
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
