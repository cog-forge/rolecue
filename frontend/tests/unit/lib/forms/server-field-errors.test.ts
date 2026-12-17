import { describe, expect, it, vi } from "vitest";
import { AxiosError, AxiosHeaders } from "axios";
import {
  applyFieldMessages,
  fieldMessages,
  readFieldIssues,
} from "@/lib/forms/server-field-errors";
import { errorsFor } from "@tests/helpers/intl";

function failure(code: string, message = "Backend English", details?: unknown) {
  return new AxiosError("failed", "ERR_BAD_REQUEST", undefined, undefined, {
    status: 400,
    statusText: "Error",
    data: { success: false, error: { code, message, details } },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

describe("readFieldIssues", () => {
  it("takes the field from details when the API names it", () => {
    expect(
      readFieldIssues(
        failure("JOB_POSTING_INPUT_INVALID", "x", {
          field: "requirements",
          index: 2,
          reason: "too_short",
        }),
      ),
    ).toEqual([
      {
        field: "requirements",
        index: 2,
        code: "JOB_POSTING_INPUT_INVALID",
        reason: "too_short",
        message: "x",
      },
    ]);
  });

  it("knows the field of a code that names exactly one", () => {
    expect(
      readFieldIssues(failure("QUESTION_CONTENT_LENGTH"))[0],
    ).toMatchObject({ field: "content", index: null });
  });

  it("returns nothing when the error carries no field information", () => {
    expect(readFieldIssues(failure("VALIDATION_ERROR"))).toEqual([]);
    expect(readFieldIssues(failure("SOMETHING_NEW", "m", { x: 1 }))).toEqual(
      [],
    );
    expect(readFieldIssues(new Error("boom"))).toEqual([]);
    expect(
      readFieldIssues(new AxiosError("Network Error", "ERR_NETWORK")),
    ).toEqual([]);
  });

  it("drops an index that is not a whole number", () => {
    expect(
      readFieldIssues(
        failure("JOB_POSTING_INPUT_INVALID", "m", {
          field: "requirements",
          index: "1",
        }),
      )[0]?.index,
    ).toBeNull();
  });

  it("ignores details that are not a plain field name", () => {
    expect(
      readFieldIssues(failure("VALIDATION_ERROR", "m", { field: 42 })),
    ).toEqual([]);
    expect(
      readFieldIssues(failure("VALIDATION_ERROR", "m", { field: "" })),
    ).toEqual([]);
  });
});

describe("fieldMessages", () => {
  it("translates a known code in each language, under the form's field", () => {
    const error = failure(
      "QUESTION_CONTENT_LENGTH",
      "content must contain 1 to 1000 characters",
    );
    expect(fieldMessages(errorsFor("en"), error)).toEqual([
      {
        name: "content",
        message:
          "A question must be between 1 and 1,000 characters. Shorten it and try again.",
      },
    ]);
    expect(fieldMessages(errorsFor("vi"), error)[0]?.message).toBe(
      "Câu hỏi phải dài từ 1 đến 1.000 ký tự. Hãy rút gọn rồi thử lại.",
    );
  });

  it("maps a server field to the form's own field name, including nested paths", () => {
    const error = failure("JOB_POSTING_INPUT_INVALID", "x", {
      field: "requirements",
      index: 1,
      reason: "contact",
    });
    const messages = fieldMessages(errorsFor("en"), error, {
      name: (issue) =>
        issue.field === "requirements" && issue.index !== null
          ? `requirements.${issue.index}.name`
          : null,
      reason: (issue) =>
        issue.reason === "contact" ? "No links, please." : undefined,
    });
    expect(messages).toEqual([
      { name: "requirements.1.name", message: "No links, please." },
    ]);
  });

  it("shows the server's line for a generic validation code under a field", () => {
    const error = failure("VALIDATION_ERROR", "invalid difficulty", {
      field: "difficulty",
    });
    expect(fieldMessages(errorsFor("en"), error)).toEqual([
      { name: "difficulty", message: "invalid difficulty" },
    ]);
  });

  it("uses the server field name as is when the form does not rename it", () => {
    const error = failure("VALIDATION_ERROR", "m", {
      field: "salary.max",
    });
    expect(fieldMessages(errorsFor("en"), error)[0]?.name).toBe("salary.max");
  });

  it("drops a field the form does not have, so the caller falls back to its banner", () => {
    const error = failure("QUESTION_CONTENT_LENGTH");
    expect(fieldMessages(errorsFor("en"), error, { name: () => null })).toEqual(
      [],
    );
  });

  it("shows the server message for a field under an unknown code, never the raw code", () => {
    const error = failure("SOMETHING_NEW", "Backend English", {
      field: "title",
    });
    const [message] = fieldMessages(errorsFor("en"), error);
    expect(message).toEqual({ name: "title", message: "Backend English" });
    expect(message?.message).not.toContain("SOMETHING_NEW");
  });

  it("falls back to the generic line when an unknown code has no message either", () => {
    const error = new AxiosError("failed", "ERR", undefined, undefined, {
      status: 400,
      statusText: "Error",
      data: {
        success: false,
        error: { code: "SOMETHING_NEW", details: { field: "title" } },
      },
      headers: new AxiosHeaders(),
      config: { headers: new AxiosHeaders() },
    });
    expect(fieldMessages(errorsFor("en"), error)[0]?.message).toBe(
      "Something went wrong. Try again.",
    );
  });
});

describe("applyFieldMessages", () => {
  it("sets every message and asks for focus on the first one only", () => {
    const setError = vi.fn();
    applyFieldMessages(setError, [
      { name: "a", message: "A" },
      { name: "b", message: "B" },
    ]);
    expect(setError).toHaveBeenNthCalledWith(
      1,
      "a",
      { type: "server", message: "A" },
      { shouldFocus: true },
    );
    expect(setError).toHaveBeenNthCalledWith(
      2,
      "b",
      { type: "server", message: "B" },
      { shouldFocus: false },
    );
  });
});
