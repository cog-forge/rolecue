import { isAxiosError } from "axios";
import { StorageUploadError } from "@/lib/api/signed-storage-request";
import { fieldSummary } from "@/lib/forms/server-field-errors";
import {
  isApiErrorCode,
  isNonSpecificCode,
  type ErrorTranslator,
} from "./api-error-codes";

export {
  isApiErrorCode,
  isNonSpecificCode,
  type ApiErrorCode,
  type ErrorTranslator,
} from "./api-error-codes";

type Envelope = { error?: { code?: unknown; message?: unknown } };

// Reads the Go envelope { success:false, error:{ code, message } } without trusting its shape.
// `message` is the backend's English text: keep it for logs, never show it when a code is mapped.
export function readApiError(error: unknown) {
  if (error instanceof StorageUploadError)
    return {
      status: 0,
      code: error.code,
      message: error.message,
      network: error.network,
    };
  if (!isAxiosError<Envelope>(error))
    return { status: 0, code: null, message: null, network: false };
  const body = error.response?.data?.error;
  return {
    status: error.response?.status ?? 0,
    code: typeof body?.code === "string" ? body.code : null,
    message: typeof body?.message === "string" ? body.message : null,
    network: !error.response,
  };
}

// Translated text for an API failure, chosen by the stable error code and the fields it names:
// 1. a specific code the catalog knows (errors.api.<CODE>),
// 2. the refused fields, when the API names them (so a validation failure never reads as the bare
//    "Some of the information isn't valid" line; a form that shows them under its fields skips this),
// 3. a non-specific code the catalog knows, unless the caller passed its own translated copy,
// 4. the caller's own copy, if it passed one,
// 5. "can't reach RoleCue" when there was no response, 6. rate limiting, 7. a generic line.
export function apiErrorMessage(
  t: ErrorTranslator,
  error: unknown,
  fallback?: string,
) {
  const { code, status, network } = readApiError(error);
  if (isApiErrorCode(code) && !isNonSpecificCode(code)) return t(`api.${code}`);
  const fields = fieldSummary(t, error);
  if (fields) return fields;
  if (isApiErrorCode(code) && !fallback) return t(`api.${code}`);
  if (fallback) return fallback;
  if (network) return t("network");
  if (status === 429) return t("tooManyRequests");
  return t("generic");
}
