import { describe, expect, it } from "vitest";
import {
  normalizeQuestionText,
  sameQuestionText,
} from "@/features/recruiter/question-bank-v2/utils/duplicate";

describe("duplicate question text", () => {
  it("ignores case, spacing and punctuation", () => {
    expect(normalizeQuestionText("  Explain   Closures?! ")).toBe(
      "explain closures",
    );
    expect(sameQuestionText("Explain closures.", "explain  CLOSURES")).toBe(
      true,
    );
  });

  it("treats different wording as a different question", () => {
    expect(sameQuestionText("Explain closures", "Explain closures in Go")).toBe(
      false,
    );
  });

  it("never matches empty text", () => {
    expect(sameQuestionText("", "")).toBe(false);
    expect(sameQuestionText("?!", "...")).toBe(false);
  });
});
