import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { GradedQuestionList } from "@/features/report/components/report-scoring";
import type {
  GradedQuestion,
  ReportQuestion,
} from "@/features/report/schemas/report-schema";

// KAN-394: the report and the Recruiter's result show how hard each asked question was.

const graded = (
  number: number,
  difficulty: GradedQuestion["difficulty"],
): GradedQuestion => ({
  question_number: number,
  status: "not_answered",
  rubric_name: null,
  total: null,
  earned: 0,
  max: 0,
  metrics: [],
  criteria: [],
  difficulty,
});

const questions: ReportQuestion[] = [
  {
    position: 1,
    question_number: 1,
    kind: "core",
    question: "Design a queue?",
    answer: "Partitions.",
    feedback: null,
  },
];

describe("GradedQuestionList difficulty", () => {
  it("labels each question with the level it was asked at", () => {
    renderWithIntl(
      <GradedQuestionList
        graded={[graded(1, "easy"), graded(2, "hard")]}
        questions={questions}
      />,
    );
    const labels = screen.getAllByTestId("question-difficulty");
    expect(labels.map((label) => label.textContent)).toEqual([
      "Difficulty: Easy",
      "Difficulty: Hard",
    ]);
  });

  it("shows no label for a report that does not carry the level", () => {
    renderWithIntl(
      <GradedQuestionList
        graded={[graded(1, undefined), graded(2, null)]}
        questions={questions}
      />,
    );
    expect(screen.queryByTestId("question-difficulty")).toBeNull();
  });
});
