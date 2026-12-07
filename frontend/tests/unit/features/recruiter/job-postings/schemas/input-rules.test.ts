import { describe, expect, it } from "vitest";
import {
  looksLikeInjection,
  requirementNameProblem,
  type RequirementNameProblem,
} from "@/features/recruiter/job-postings/schemas/input-rules";
import cases from "@tests/fixtures/requirement-input-rules.json";

// The Go service reads the same file (api/internal/features/jobposting/service/shared_rules_test.go), so the
// form and the API refuse the same input.
const serverReason: Record<RequirementNameProblem, string> = {
  tooShort: "too_short",
  noLetter: "no_letter",
  repeated: "repeated",
  contact: "contact",
  injection: "injection",
};

describe("shared requirement name cases", () => {
  it.each(cases.names)("$name -> $reason", ({ name, reason }) => {
    const problem = requirementNameProblem(name);
    expect(problem ? serverReason[problem] : null).toBe(reason);
  });
});

describe("shared refinement note cases", () => {
  it.each(cases.notes)("$note -> $reason", ({ note, reason }) => {
    expect(looksLikeInjection(note)).toBe(reason === "injection");
  });
});
