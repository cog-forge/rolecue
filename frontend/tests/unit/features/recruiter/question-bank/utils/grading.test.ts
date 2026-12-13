import { describe, expect, it } from "vitest";
import {
  answerWordCount,
  createGradingSchema,
} from "@/features/recruiter/question-bank/schemas/grading-schema";
describe("expected answer draft", () => {
  it("counts words across Unicode whitespace and puts no length limit on the answer", () => {
    expect(answerWordCount(" one\n two\tthree ")).toBe(3);
    const schema = createGradingSchema();
    const ok = (expected_answer: string) =>
      schema.safeParse({
        difficulty: "medium",
        rubric_id: "",
        expected_answer,
        reviewed: true,
      }).success;
    expect(ok("")).toBe(true);
    expect(ok("😀".repeat(10))).toBe(true);
    // Far past the old 100 word and 1000 character limits.
    expect(ok("word ".repeat(5000))).toBe(true);
    expect(ok("界".repeat(20000))).toBe(true);
  });
});
