import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import { GradingEditor } from "@/features/recruiter/question-bank/components/grading-editor";
import { DifficultyGaps } from "@/features/recruiter/question-bank/components/difficulty-gaps";
import { bankSchema } from "@/features/recruiter/question-bank/schemas/question-bank-schema";

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: api }));

// Radix Select calls scrollIntoView when it opens; jsdom does not implement it.
if (!HTMLElement.prototype.scrollIntoView)
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: () => {},
  });

const id = "11111111-1111-4111-8111-111111111111",
  postingId = "33333333-3333-4333-8333-333333333333";
const question = {
  id,
  content: "Explain a mechanism.",
  rubric_id: null,
  expected_answer: null,
  grading_incomplete: true,
  grading_issues: ["missing_rubric", "missing_expected_answer"],
  revision: "a".repeat(64),
};
const bankOf = (editable: boolean, difficulty?: string) =>
  bankSchema.parse({
    questions: [{ ...question, ...(difficulty ? { difficulty } : {}) }],
    posting_status: editable ? "pending" : "open",
    editable,
    max_question_length: 1000,
    generation_size: 20,
    review_submitted: false,
  });
const envelope = (data: unknown) => ({ data: { success: true, data } });

function mount(children: React.ReactNode, locale: "en" | "vi" = "en") {
  return renderWithIntl(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
          },
        })
      }
    >
      {children}
    </QueryClientProvider>,
    { locale },
  );
}
const callbacks = () => ({
  onSaved: vi.fn(),
  onDirtyChange: vi.fn(),
  onPendingChange: vi.fn(),
});
beforeEach(() => vi.clearAllMocks());

describe("question difficulty", () => {
  it("reads a question without a difficulty as medium and no gaps as an empty list", () => {
    const bank = bankOf(true);
    expect(bank.questions[0].difficulty).toBe("medium");
    expect(bank.difficulty_gaps).toEqual([]);
    expect(() => bankOf(true, "expert")).toThrow();
  });

  it("saves a difficulty-only change with the question's revision", async () => {
    const bank = bankOf(true);
    api.patch.mockResolvedValue(
      envelope({ ...question, difficulty: "hard", revision: "b".repeat(64) }),
    );
    const cb = callbacks();
    mount(
      <GradingEditor
        question={bank.questions[0]}
        number={1}
        postingId={postingId}
        bank={bank}
        rubrics={[]}
        {...cb}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Scoring setup for question 1" }),
    );
    expect(
      screen.getByRole("combobox", { name: "Difficulty" }),
    ).toHaveTextContent("Medium");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Difficulty" }), {
      key: "ArrowDown",
    });
    fireEvent.keyDown(await screen.findByRole("option", { name: "Hard" }), {
      key: "Enter",
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save draft" })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(cb.onSaved).toHaveBeenCalledOnce());
    expect(api.patch).toHaveBeenCalledWith(
      `/job-postings/${postingId}/questions/${id}`,
      {
        difficulty: "hard",
        rubric_id: null,
        expected_answer: null,
        previous_revision: question.revision,
      },
    );
  });

  it("shows the difficulty read-only once the bank is locked", () => {
    const bank = bankOf(false, "easy");
    mount(
      <GradingEditor
        question={bank.questions[0]}
        number={1}
        postingId={postingId}
        bank={bank}
        rubrics={[]}
        {...callbacks()}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "View scoring setup for question 1" }),
    );
    expect(screen.getByText("Easy")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("names each evaluation area that misses a difficulty, in both languages", () => {
    const gaps = [
      {
        metric_id: "44444444-4444-4444-8444-444444444444",
        metric_name: "Problem Solving",
        missing: ["easy" as const, "hard" as const],
      },
    ];
    const { unmount } = mount(<DifficultyGaps gaps={gaps} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Problem Solving: no Easy or Hard question",
    );
    unmount();
    mount(<DifficultyGaps gaps={gaps} />, "vi");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Problem Solving: chưa có câu mức Dễ hoặc Khó",
    );
  });

  it("renders nothing without gaps", () => {
    const { container } = mount(<DifficultyGaps gaps={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
