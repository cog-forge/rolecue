import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import {
  REPORT_MAX_POLLS,
  REPORT_POLL_MS,
  REPORT_SLOW_POLL_MS,
  ReportOverview,
} from "@/features/report/components/report-overview";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  user: {
    id: "11111111-1111-4111-8111-111111111111",
    full_name: "Cand",
    email: "cand@example.com",
    role: "candidate" as const,
    email_verified: true,
    is_locked: false,
    image: null,
  },
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: mocks.get, post: mocks.post },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));

const INTERVIEW = "22222222-2222-4222-8222-222222222222";
const METRIC_A = "55555555-5555-4555-8555-555555555551";
const METRIC_B = "55555555-5555-4555-8555-555555555552";

const report = (over: Record<string, unknown> = {}) => ({
  interview_id: INTERVIEW,
  type: "practice",
  status: "completed",
  overall_score: 72,
  started_at: "2026-10-20T08:00:00Z",
  completed_at: "2026-10-20T08:30:00Z",
  summary: "Clear structure, thin examples.",
  scoring: {
    method: "rubric",
    outcome: "partial",
    withheld_reason: null,
    assigned_questions: 2,
    graded_questions: 1,
    weight_total: 2,
    decimals: 2,
  },
  breakdown: [
    {
      metric_id: METRIC_A,
      name: "Communication",
      score: 80,
      weight: 1,
      question_count: 1,
    },
    {
      metric_id: METRIC_B,
      name: "Depth",
      score: 64,
      weight: 1,
      question_count: 1,
    },
  ],
  graded_questions: [
    {
      question_number: 1,
      status: "graded",
      rubric_name: "Describe hands-on technical experience",
      total: 72,
      earned: 18,
      max: 25,
      metrics: [],
      criteria: [
        {
          criterion_id: "66666666-6666-4666-8666-666666666661",
          name: "Describes their own contribution",
          metric_id: METRIC_A,
          metric_name: "Communication",
          points: 8,
          max_points: 10,
          evidence: "built an API",
          evidence_position: 1,
          feedback: "Clear ownership.",
        },
      ],
    },
    {
      question_number: 2,
      status: "not_answered",
      rubric_name: null,
      total: null,
      earned: 0,
      max: 0,
      metrics: [],
      criteria: [],
    },
  ],
  questions: [
    {
      position: 1,
      question_number: 1,
      kind: "core",
      question: "Tell me about a project.",
      answer: "I built an API.",
      feedback: "Name the impact.",
    },
    {
      position: 2,
      question_number: 2,
      kind: "core",
      question: "Why this role?",
      answer: null,
      feedback: null,
    },
  ],
  ...over,
});

const envelope = (data: unknown) => ({ data: { success: true, data } });

function failure(status: number, code = "INTERNAL_ERROR") {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "Error",
    data: { success: false, error: { code, message: "server says" } },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

function renderReport(id = INTERVIEW) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <ReportOverview reportId={id} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockReset();
});

describe("ReportOverview", () => {
  it("shows a loading state, then the completed practice report", async () => {
    mocks.get.mockResolvedValue(envelope(report()));
    renderReport();
    expect(screen.getByRole("status")).toHaveTextContent(
      /loading your report/i,
    );

    expect(
      await screen.findByRole("heading", { name: "Practice interview" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("overall-score")).toHaveTextContent(
      "72.00 / 100",
    );
    expect(
      screen.queryByText("Practice result flagged for review"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("scoring-outcome")).toHaveTextContent("Partial");
    expect(screen.getByTestId("overall-formula")).toHaveTextContent(
      "(80.00 × 1 + 64.00 × 1) ÷ 2 = 72.00",
    );
    expect(
      screen.getByText("Clear structure, thin examples."),
    ).toBeInTheDocument();
    // The grading of question 1 sits with its answer; it opens with the keyboard (native disclosure).
    const grading = screen.getByTestId("question-grading");
    expect(grading).toHaveTextContent("18 / 25 points");
    expect(
      within(grading).getByText("Describes their own contribution"),
    ).toBeInTheDocument();

    const communication = screen.getByRole("progressbar", {
      name: "Communication",
    });
    expect(communication).toHaveAttribute("aria-valuenow", "80");
    expect(screen.getByRole("progressbar", { name: "Depth" })).toHaveAttribute(
      "aria-valuenow",
      "64",
    );

    expect(screen.getByText("Tell me about a project.")).toBeInTheDocument();
    expect(screen.getByText("I built an API.")).toBeInTheDocument();
    expect(screen.queryByText("Name the impact.")).not.toBeInTheDocument();
    expect(screen.getByText("No answer recorded.")).toBeInTheDocument();

    expect(mocks.get).toHaveBeenCalledWith(`/interviews/${INTERVIEW}/report`, {
      signal: expect.any(AbortSignal),
    });
  });

  it("labels each question of the practice report with the difficulty it was asked at (KAN-394)", async () => {
    const base = report();
    mocks.get.mockResolvedValue(
      envelope(
        report({
          graded_questions: base.graded_questions.map((item, index) => ({
            ...item,
            difficulty: index === 0 ? "hard" : "easy",
          })),
        }),
      ),
    );
    renderReport();
    await screen.findByRole("heading", { name: "Practice interview" });
    expect(
      screen.getAllByTestId("question-difficulty").map((el) => el.textContent),
    ).toEqual(["Difficulty: Hard", "Difficulty: Easy"]);
  });

  it("warns about a flagged practice session while still showing its score", async () => {
    mocks.get.mockResolvedValue(envelope(report({ injection_flagged: true })));
    renderReport();

    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent("Practice result flagged for review");
    expect(notice).toHaveTextContent(
      "This session does not count toward your roadmap progress.",
    );
    expect(screen.getByTestId("overall-score")).toHaveTextContent(
      "72.00 / 100",
    );
    expect(mocks.get).toHaveBeenCalledTimes(1);
  });

  it("says the Candidate left early and counts the unanswered questions", async () => {
    const answered = {
      position: 1,
      question_number: 1,
      kind: "core",
      question: "Q1",
      answer: "A1",
      feedback: null,
    };
    mocks.get.mockResolvedValue(
      envelope(
        report({
          end_reason: "left",
          question_count: 8,
          questions: [
            answered,
            { ...answered, position: 2, question_number: 2 },
          ],
        }),
      ),
    );
    renderReport();
    const notice = await screen.findByTestId("report-end-notice");
    expect(
      within(notice).getByRole("heading", {
        name: "You left the interview early",
      }),
    ).toBeInTheDocument();
    expect(notice).toHaveTextContent(
      "2 of 8 questions answered; 6 questions not answered.",
    );
  });

  it("explains an interview that ran out of time", async () => {
    mocks.get.mockResolvedValue(
      envelope(report({ end_reason: "timed_out", question_count: 2 })),
    );
    renderReport();
    const notice = await screen.findByTestId("report-end-notice");
    expect(
      within(notice).getByRole("heading", {
        name: "This interview ended because time ran out",
      }),
    ).toBeInTheDocument();
  });

  it("explains an interview the interviewer stopped early (KAN-392)", async () => {
    mocks.get.mockResolvedValue(
      envelope(report({ end_reason: "stopped_early", question_count: 4 })),
    );
    renderReport();
    const notice = await screen.findByTestId("report-end-notice");
    expect(
      within(notice).getByRole("heading", {
        name: "This interview ended early",
      }),
    ).toBeInTheDocument();
  });

  it("explains an abandoned interview and shows nothing for a normal completion", async () => {
    mocks.get.mockResolvedValue(
      envelope(report({ end_reason: "abandoned", question_count: 2 })),
    );
    const view = renderReport();
    expect(
      await screen.findByText("This interview ended because it was inactive"),
    ).toBeInTheDocument();
    view.unmount();

    mocks.get.mockResolvedValue(envelope(report({ end_reason: "completed" })));
    renderReport();
    await screen.findByRole("heading", { name: "Practice interview" });
    expect(screen.queryByTestId("report-end-notice")).not.toBeInTheDocument();
  });

  it("shows a follow-up under its core question, numbered by core questions", async () => {
    mocks.get.mockResolvedValue(
      envelope(
        report({
          questions: [
            {
              position: 1,
              question_number: 1,
              kind: "core",
              question: "How would you design a rate limiter?",
              answer: "A token bucket.",
              feedback: "Good start.",
            },
            {
              position: 2,
              question_number: 1,
              kind: "follow_up",
              question: "How do bursts refill?",
              answer: "At a fixed rate.",
              feedback: "Clear refill rule.",
            },
            {
              position: 3,
              question_number: 2,
              kind: "core",
              question: "How do you test it?",
              answer: null,
              feedback: null,
            },
          ],
        }),
      ),
    );
    renderReport();
    const core = (
      await screen.findByText("How would you design a rate limiter?")
    ).closest("li") as HTMLElement;
    const followUp = within(core).getByTestId("question-followup");
    expect(followUp).not.toHaveAttribute("open");
    expect(within(followUp).getByText("Follow-up")).toBeInTheDocument();
    expect(
      within(followUp).getByText("How do bursts refill?"),
    ).toBeInTheDocument();
    expect(within(core).queryByText("Good start.")).not.toBeInTheDocument();
    expect(
      within(core).queryByText("Clear refill rule."),
    ).not.toBeInTheDocument();
    expect(followUp.closest("li")).not.toBe(core);
    expect(within(followUp).getByText("At a fixed rate.")).toBeInTheDocument();
    const second = screen
      .getByText("How do you test it?")
      .closest("li") as HTMLElement;
    expect(within(second).getByText("2", { exact: true })).toBeInTheDocument();
    expect(within(second).queryByText("Follow-up")).not.toBeInTheDocument();
  });

  it("renders metric names exactly as the API sends them", async () => {
    mocks.get.mockResolvedValue(
      envelope(
        report({
          breakdown: [
            {
              metric_id: METRIC_A,
              name: "Ownership",
              score: 10,
              weight: 1,
              question_count: 1,
            },
          ],
        }),
      ),
    );
    renderReport();
    const bars = await screen.findAllByRole("progressbar");
    expect(bars).toHaveLength(1);
    expect(
      within(bars[0].parentElement as HTMLElement).getByText("Ownership"),
    ).toBeInTheDocument();
  });

  it("keeps the in-progress interview honest, with a check-again action", async () => {
    mocks.get.mockResolvedValue(
      envelope(
        report({
          status: "in_progress",
          overall_score: null,
          completed_at: null,
          summary: null,
          breakdown: null,
          questions: null,
        }),
      ),
    );
    renderReport();
    expect(
      await screen.findByRole("heading", {
        name: "This interview isn't finished yet",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/overall score/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
  });

  it("shows evaluating state while the scores are not ready", async () => {
    mocks.get.mockResolvedValue(
      envelope(
        report({
          status: "pending",
          overall_score: null,
          summary: null,
          breakdown: null,
          questions: null,
        }),
      ),
    );
    renderReport();
    expect(
      await screen.findByRole("heading", {
        name: "Your interview is being evaluated",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Scores and feedback will appear here when the evaluation is done.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("We'll update this page automatically."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Check again" }),
    ).not.toBeInTheDocument();
  });

  it("reports a failed evaluation without showing any score", async () => {
    mocks.get.mockResolvedValue(
      envelope(
        report({
          status: "failed",
          overall_score: null,
          summary: null,
          breakdown: null,
          questions: null,
        }),
      ),
    );
    renderReport();
    expect(
      await screen.findByRole("heading", {
        name: "We couldn't evaluate this interview",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Overall score")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Check again" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Retry evaluation" }),
    ).toBeEnabled();
  });

  it("retries a failed evaluation via POST /interviews/:id/complete and handles exhausted retries", async () => {
    mocks.get
      .mockResolvedValueOnce(
        envelope(
          report({
            status: "failed",
            overall_score: null,
            summary: null,
            breakdown: null,
            questions: null,
          }),
        ),
      )
      .mockResolvedValueOnce(
        envelope(
          report({
            status: "pending",
            overall_score: null,
            summary: null,
            breakdown: null,
            questions: null,
          }),
        ),
      );
    mocks.post.mockResolvedValueOnce({ data: { success: true } });
    renderReport();
    const retry = await screen.findByRole("button", {
      name: "Retry evaluation",
    });
    fireEvent.click(retry);
    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith(
        `/interviews/${INTERVIEW}/complete`,
      ),
    );
    expect(
      await screen.findByRole("heading", {
        name: "Your interview is being evaluated",
      }),
    ).toBeInTheDocument();
  });

  it("hides the retry button and explains when evaluation retries are exhausted", async () => {
    mocks.get.mockResolvedValue(
      envelope(
        report({
          status: "failed",
          overall_score: null,
          summary: null,
          breakdown: null,
          questions: null,
        }),
      ),
    );
    mocks.post.mockRejectedValueOnce(
      failure(409, "EVALUATION_ATTEMPTS_EXCEEDED"),
    );
    renderReport();
    fireEvent.click(
      await screen.findByRole("button", { name: "Retry evaluation" }),
    );
    expect(
      await screen.findByText(
        "The maximum number of evaluation retry attempts has been reached for this interview.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Retry evaluation" }),
    ).not.toBeInTheDocument();
  });

  it("links an in-progress report directly back to the interview room", async () => {
    mocks.get.mockResolvedValue(
      envelope(
        report({
          status: "in_progress",
          completed_at: null,
          overall_score: null,
          summary: null,
          breakdown: null,
          questions: null,
        }),
      ),
    );
    renderReport();
    expect(
      await screen.findByRole("link", { name: "Continue interview" }),
    ).toHaveAttribute("href", `/interviews/${INTERVIEW}/room`);
  });

  it("shows only the status for a recruitment report the Candidate may see", async () => {
    const applicationId = "77777777-7777-4777-8777-777777777777";
    mocks.get.mockResolvedValue(
      envelope(
        report({
          application_id: applicationId,
          type: "recruitment",
          overall_score: undefined,
          summary: null,
          scoring: null,
          breakdown: null,
          questions: null,
          graded_questions: null,
        }),
      ),
    );
    renderReport();
    expect(
      await screen.findByRole("heading", { name: "Recruitment interview" }),
    ).toBeInTheDocument();
    // A recruitment Candidate gets no score at all: the Recruiter announces the result.
    expect(screen.queryByTestId("scoring-summary")).not.toBeInTheDocument();
    expect(screen.queryByText(/\/ 100/)).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Detailed feedback for recruitment interviews is not shown here.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View my application" }),
    ).toHaveAttribute("href", `/applications/${applicationId}`);
  });

  it("shows a recruitment interview whose evaluation failed as submitted, without a retry", async () => {
    mocks.get.mockResolvedValue(
      envelope(
        report({
          type: "recruitment",
          status: "failed",
          overall_score: undefined,
          summary: null,
          scoring: null,
          breakdown: null,
          questions: null,
          graded_questions: null,
        }),
      ),
    );
    renderReport();
    expect(
      await screen.findByText(
        "The recruiter will review your interview and update the status on your application.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/evaluat/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Retry evaluation" }),
    ).not.toBeInTheDocument();
  });

  it("shows a not-found state for a report the Candidate cannot read", async () => {
    mocks.get.mockRejectedValue(failure(404, "INTERVIEW_NOT_FOUND"));
    renderReport();
    expect(
      await screen.findByRole("heading", {
        name: "We couldn't find this report",
        level: 1,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Open interview history" }),
    ).toHaveAttribute("href", "/history");
  });

  it("explains a refused request as an access problem", async () => {
    mocks.get.mockRejectedValue(failure(403, "FORBIDDEN"));
    renderReport();
    expect(
      await screen.findByRole("heading", {
        name: "You don't have access to this report",
        level: 1,
      }),
    ).toBeInTheDocument();
  });

  it("offers a retry when the report cannot load", async () => {
    mocks.get
      .mockRejectedValueOnce(failure(500))
      .mockResolvedValueOnce(envelope(report()));
    renderReport();
    expect(
      await screen.findByRole("heading", {
        name: "We couldn't load this report",
        level: 1,
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "Practice interview" }),
    ).toBeInTheDocument();
  });

  it("rejects an invalid link without calling the API and offers a history link", () => {
    renderReport("not-a-uuid");
    expect(
      screen.getByRole("heading", { name: "This link isn't valid", level: 1 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Open interview history" }),
    ).toHaveAttribute("href", "/history");
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("renders status and scoring outcome badges with icons and semantic variants", async () => {
    mocks.get.mockResolvedValueOnce(envelope(report({ status: "failed" })));
    const first = renderReport();
    const failedBadge = await screen.findByText("Evaluation failed");
    expect(failedBadge).toHaveAttribute("data-variant", "destructive");
    expect(failedBadge.querySelector("svg")).not.toBeNull();
    first.unmount();

    mocks.get.mockResolvedValueOnce(envelope(report()));
    renderReport();
    const completedBadge = await screen.findByText("Completed", {
      selector: '[data-slot="badge"]',
    });
    expect(completedBadge).toHaveAttribute("data-variant", "positive");
    expect(completedBadge.querySelector("svg")).not.toBeNull();
    const outcomeBadge = screen.getByTestId("scoring-outcome");
    expect(outcomeBadge.querySelector("svg")).not.toBeNull();
  });

  describe("while evaluation is pending", () => {
    const pending = envelope(
      report({
        status: "pending",
        overall_score: null,
        summary: null,
        breakdown: null,
        questions: null,
      }),
    );
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    });
    afterEach(() => vi.useRealTimers());

    it("refreshes by itself and stops once the report is completed", async () => {
      mocks.get
        .mockResolvedValueOnce(pending)
        .mockResolvedValueOnce(pending)
        .mockResolvedValue(envelope(report()));
      renderReport();
      expect(
        await screen.findByText("We'll update this page automatically."),
      ).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(REPORT_POLL_MS));
      await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
      await act(() => vi.advanceTimersByTimeAsync(REPORT_POLL_MS));
      expect(
        await screen.findByRole("heading", { name: "Overall score" }),
      ).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(REPORT_POLL_MS * 3));
      expect(
        mocks.get.mock.calls.filter(
          ([path]) => typeof path === "string" && path.endsWith("/report"),
        ),
      ).toHaveLength(3);
    });

    it("slows polling after the initial burst instead of stopping", async () => {
      mocks.get.mockResolvedValue(pending);
      renderReport();
      await screen.findByText("We'll update this page automatically.");
      for (let poll = 1; poll < REPORT_MAX_POLLS; poll++)
        await act(() => vi.advanceTimersByTimeAsync(REPORT_POLL_MS));
      expect(mocks.get).toHaveBeenCalledTimes(REPORT_MAX_POLLS);
      // After the burst, a short interval does not trigger another fetch; the slower interval does.
      await act(() => vi.advanceTimersByTimeAsync(REPORT_POLL_MS));
      expect(mocks.get).toHaveBeenCalledTimes(REPORT_MAX_POLLS);
      await act(() =>
        vi.advanceTimersByTimeAsync(REPORT_SLOW_POLL_MS - REPORT_POLL_MS),
      );
      expect(mocks.get).toHaveBeenCalledTimes(REPORT_MAX_POLLS + 1);
      expect(
        screen.queryByRole("button", { name: "Check again" }),
      ).not.toBeInTheDocument();
    });

    it("backs off to the slower interval when refreshes fail", async () => {
      mocks.get.mockResolvedValueOnce(pending).mockRejectedValue(failure(500));
      renderReport();
      await screen.findByText("We'll update this page automatically.");
      for (let poll = 1; poll < REPORT_MAX_POLLS; poll++)
        await act(() => vi.advanceTimersByTimeAsync(REPORT_POLL_MS));
      expect(mocks.get).toHaveBeenCalledTimes(REPORT_MAX_POLLS);
      await act(() => vi.advanceTimersByTimeAsync(REPORT_POLL_MS));
      expect(mocks.get).toHaveBeenCalledTimes(REPORT_MAX_POLLS);
    });

    it("does not poll a failed evaluation", async () => {
      mocks.get.mockResolvedValue(
        envelope(report({ status: "failed", overall_score: null })),
      );
      renderReport();
      await screen.findByText("Practice interview");
      await act(() => vi.advanceTimersByTimeAsync(REPORT_POLL_MS * 3));
      expect(mocks.get).toHaveBeenCalledTimes(1);
    });
  });

  it("keeps a skip apart from a recording failure", async () => {
    const base = report();
    mocks.get.mockResolvedValue(
      envelope(
        report({
          graded_questions: [
            {
              ...base.graded_questions[1],
              question_number: 1,
              status: "skipped",
              max: 10,
              total: 0,
            },
          ],
          questions: [
            {
              ...base.questions[1],
              position: 1,
              question_number: 1,
              skipped: true,
            },
          ],
          unanswered_question: {
            question_number: 2,
            question: "What would you change?",
            reason: "recording_failed",
          },
        }),
      ),
    );
    renderReport();

    const skipped = await screen.findByTestId("question-skipped");
    expect(skipped).toHaveTextContent("Skipped: counted as 0 points.");
    const skippedPoints = within(skipped).getByTestId("grade-points");
    expect(skippedPoints).toHaveAttribute("data-grade-color", "#dc2626");
    expect(skippedPoints).toHaveTextContent("0 / 10");
    // The grading line already says it; the answer block no longer repeats "Skipped.".
    expect(screen.queryByText("Skipped.")).toBeNull();
    const open = screen.getByTestId("report-unanswered");
    expect(open).toHaveTextContent("What would you change?");
    expect(open).toHaveTextContent("Recording failed");
  });
});
