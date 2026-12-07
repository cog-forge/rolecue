import { describe, expect, it } from "vitest";
import { AxiosError, AxiosHeaders } from "axios";
import { inputIssue } from "@/features/recruiter/job-postings/utils/api-error";

const failure = (data: unknown) =>
  new AxiosError("failure", "ERR_BAD_REQUEST", undefined, undefined, {
    status: 400,
    statusText: "Bad Request",
    data,
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
const refused = (details: unknown, code = "JOB_POSTING_INPUT_INVALID") =>
  failure({ success: false, error: { code, message: "refused", details } });

describe("inputIssue", () => {
  it("reads the refused requirement and the refused note", () => {
    expect(
      inputIssue(
        refused({ field: "requirements", index: 2, reason: "no_letter" }),
      ),
    ).toEqual({ field: "requirements", index: 2, reason: "no_letter" });
    expect(
      inputIssue(refused({ field: "refinement_note", reason: "injection" })),
    ).toEqual({ field: "refinement_note", index: null, reason: "injection" });
  });

  it.each([
    [
      "another code",
      refused(
        { field: "requirements", index: 0, reason: "contact" },
        "VALIDATION_ERROR",
      ),
    ],
    ["no details", refused(undefined)],
    ["an unknown field", refused({ field: "title", reason: "contact" })],
    [
      "an unknown reason",
      refused({ field: "requirements", index: 0, reason: "rude" }),
    ],
    ["a missing reason", refused({ field: "requirements", index: 0 })],
    ["not an API error", new Error("boom")],
    ["not an error", null],
  ])("ignores %s", (_, error) => {
    expect(inputIssue(error)).toBeNull();
  });

  it("drops an index that is not a whole number", () => {
    expect(
      inputIssue(
        refused({ field: "requirements", index: "1", reason: "repeated" }),
      )?.index,
    ).toBeNull();
  });
});
