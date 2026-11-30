import { describe, expect, it } from "vitest";
import {
  humanizeQuestionType,
  isStarterQuestionType,
  slugifyQuestionType,
  starterQuestionTypes,
} from "@/features/rubrics/utils/question-types";
import { createRubricFormSchema } from "@/features/rubrics/schemas/rubric-schema";

describe("slugifyQuestionType", () => {
  it.each([
    ["API design", "api_design"],
    ["  Kiến thức nền tảng  ", "kien_thuc_nen_tang"],
    ["Đánh giá", "danh_gia"],
    ["system-design / scale", "system_design_scale"],
    ["3rd party", "rd_party"],
    ["___", ""],
    ["", ""],
  ])("turns %j into %j", (input, slug) => {
    expect(slugifyQuestionType(input)).toBe(slug);
  });

  it("never exceeds 64 characters or ends with an underscore", () => {
    const slug = slugifyQuestionType(`${"a".repeat(63)} b`);
    expect(slug.length).toBeLessThanOrEqual(64);
    expect(slug.endsWith("_")).toBe(false);
  });

  it("always produces a value the form schema accepts", () => {
    const schema = createRubricFormSchema("required", "invalid", []);
    for (const input of ["API design", "Kiến thức", "x", "a-b-c"]) {
      const result = schema.shape.question_type.safeParse(
        slugifyQuestionType(input),
      );
      expect(result.success, input).toBe(true);
    }
  });
});

describe("question type suggestions", () => {
  it("knows the starter types the system rubrics use", () => {
    for (const slug of starterQuestionTypes)
      expect(isStarterQuestionType(slug)).toBe(true);
    expect(isStarterQuestionType("api_design")).toBe(false);
  });

  it("shows a custom slug as words", () => {
    expect(humanizeQuestionType("api_design")).toBe("Api design");
    expect(humanizeQuestionType("")).toBe("");
  });
});
