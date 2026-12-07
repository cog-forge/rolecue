import { isAxiosError } from "axios";

// Reads the Go envelope { success:false, error:{ code, message } } without trusting its shape.
export function apiError(error: unknown) {
  if (!isAxiosError<{ error?: { code?: unknown; message?: unknown } }>(error))
    return { status: 0, code: null, message: null };
  const body = error.response?.data?.error;
  return {
    status: error.response?.status ?? 0,
    code: typeof body?.code === "string" ? body.code : null,
    message: typeof body?.message === "string" ? body.message : null,
  };
}

export function isAccessDenied(error: unknown) {
  return [401, 403].includes(apiError(error).status);
}

export type InputIssue = {
  field: "requirements" | "refinement_note";
  // Position of the refused requirement in the list that was sent.
  index: number | null;
  reason: "too_short" | "no_letter" | "repeated" | "contact" | "injection";
};

const inputReasons = new Set([
  "too_short",
  "no_letter",
  "repeated",
  "contact",
  "injection",
]);

// The field a JOB_POSTING_INPUT_INVALID error refused, read without trusting the details' shape.
export function inputIssue(error: unknown): InputIssue | null {
  if (!isAxiosError<{ error?: { code?: unknown; details?: unknown } }>(error))
    return null;
  const body = error.response?.data?.error;
  if (body?.code !== "JOB_POSTING_INPUT_INVALID") return null;
  const details = body.details as
    { field?: unknown; index?: unknown; reason?: unknown } | null | undefined;
  if (
    (details?.field !== "requirements" &&
      details?.field !== "refinement_note") ||
    typeof details.reason !== "string" ||
    !inputReasons.has(details.reason)
  )
    return null;
  return {
    field: details.field,
    index:
      typeof details.index === "number" && Number.isInteger(details.index)
        ? details.index
        : null,
    reason: details.reason as InputIssue["reason"],
  };
}
