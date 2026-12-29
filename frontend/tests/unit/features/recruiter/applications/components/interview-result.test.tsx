import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { InterviewEvidence } from "@/features/recruiter/applications/components/interview-evidence";
import { InterviewResult } from "@/features/recruiter/applications/components/interview-result";
import type { ApplicationInterview } from "@/features/recruiter/applications/schemas/application-detail-schema";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  user: {
    id: "11111111-1111-4111-8111-111111111111",
    full_name: "Rec",
    email: "rec@example.com",
    role: "recruiter" as const,
    email_verified: true,
    is_locked: false,
    image: null,
  },
}));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: mocks.get } }));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));

const postingId = "33333333-3333-4333-8333-333333333333";
const applicationId = "44444444-4444-4444-8444-444444444444";
const interviewId = "66666666-6666-4666-8666-666666666666";

const completed: ApplicationInterview = {
  id: interviewId,
  started_at: "2026-10-20T08:00:00Z",
  completed_at: "2026-10-20T08:30:00Z",
  status: "completed",
  score: 62.5,
  score_outcome: "partial",
  record_status: "ready",
  end_reason: "completed",
};

const goDepth = "77777777-7777-4777-8777-777777777777";
const communication = "88888888-8888-4888-8888-888888888888";

// The spec's worked example (KAN-337): two graded questions, metrics 70 and 50 weighted 60/40, overall 62.
const report = {
  success: true,
  data: {
    interview_id: interviewId,
    type: "recruitment",
    status: "completed",
    overall_score: 62,
    question_count: 2,
    started_at: "2026-10-20T08:00:00Z",
    completed_at: "2026-10-20T08:30:00Z",
    summary: "Solid Go answers, weaker on testing.",
    scoring: {
      method: "rubric",
      outcome: "complete",
      withheld_reason: null,
      assigned_questions: 2,
      graded_questions: 2,
      weight_total: 100,
      decimals: 2,
    },
    breakdown: [
      {
        metric_id: goDepth,
        name: "Go depth",
        score: 70,
        weight: 60,
        question_count: 2,
      },
      {
        metric_id: communication,
        name: "Communication",
        score: 50,
        weight: 40,
        question_count: 2,
      },
    ],
    questions: [
      {
        position: 1,
        question_number: 1,
        kind: "core",
        question: "Tell us about a service you built.",
        answer: "I built a queue worker.",
        feedback: null,
      },
    ],
    graded_questions: [
      {
        question_number: 1,
        status: "graded",
        rubric_name: "Explain a mechanism",
        total: 70,
        earned: 7,
        max: 10,
        metrics: [
          {
            metric_id: goDepth,
            name: "Go depth",
            earned: 4,
            max: 5,
            score: 80,
          },
          {
            metric_id: communication,
            name: "Communication",
            earned: 3,
            max: 5,
            score: 60,
          },
        ],
        criteria: [
          {
            criterion_id: "99999999-9999-4999-8999-999999999991",
            name: "Explains the core mechanism",
            metric_id: goDepth,
            metric_name: "Go depth",
            points: 2,
            max_points: 3,
            evidence: "I built a queue worker.",
            evidence_position: 1,
            feedback: "Names the worker but not the retry policy.",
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
  },
};
const recording = {
  success: true,
  data: {
    record_status: "ready",
    url: "https://files.example.com/rec/linh.webm?signature=test",
    expires_at: "2026-10-24T10:05:00Z",
  },
};
const transcript = {
  success: true,
  data: {
    turns: [
      {
        position: 1,
        question_number: 1,
        kind: "core",
        question: "Tell us about a service you built.",
        answer: "I built a queue worker.",
      },
      {
        position: 2,
        question_number: 1,
        kind: "follow_up",
        question: "How does it retry a failed job?",
        answer: "With backoff.",
        heard: "With back off.",
      },
      {
        position: 3,
        question_number: 2,
        kind: "core",
        question: "How do you test it?",
        answer: null,
      },
    ],
  },
};

function failure(status: number) {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "Error",
    data: {
      success: false,
      error: { code: "INTERNAL_ERROR", message: "boom" },
    },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

function routes(path: string) {
  if (path === "/recruiter/grade-bands")
    return Promise.resolve({
      data: {
        success: true,
        data: {
          bands: [
            { up_to: 50, color: "#dc2626", label: "" },
            { up_to: 70, color: "#d97706", label: "" },
            { up_to: 100, color: "#16a34a", label: "" },
          ],
          is_default: true,
        },
      },
    });
  if (path.endsWith("/report")) return Promise.resolve({ data: report });
  if (path.endsWith("/recording")) return Promise.resolve({ data: recording });
  if (path.endsWith("/transcript"))
    return Promise.resolve({ data: transcript });
  return Promise.reject(new Error(`unexpected GET ${path}`));
}

function mount(
  interview: ApplicationInterview = completed,
  evidence = false,
  onRefresh = vi.fn(),
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  renderWithIntl(
    <QueryClientProvider client={client}>
      {evidence && (
        <InterviewEvidence
          postingId={postingId}
          applicationId={applicationId}
          interview={interview}
          onRefresh={onRefresh}
          isRefreshing={false}
        />
      )}
      <InterviewResult
        interview={interview}
        onRefresh={onRefresh}
        isRefreshing={false}
      />
    </QueryClientProvider>,
  );
  return client;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockReset();
  mocks.get.mockImplementation(routes);
});

describe("InterviewResult", () => {
  it("shows the score and status without fetching recording or transcript", () => {
    mount();
    expect(screen.getByText("62.50/100")).toBeInTheDocument();
    expect(screen.getByText("Evaluated")).toBeInTheDocument();
    expect(mocks.get).not.toHaveBeenCalledWith(
      expect.stringMatching(/\/(recording|transcript)$/),
      expect.anything(),
    );
  });

  it("says the interview is unfinished and offers no evaluation while in progress", () => {
    mount({
      ...completed,
      completed_at: null,
      status: "in_progress",
      score: null,
    });
    expect(screen.getByText("Not scored yet")).toBeInTheDocument();
    expect(
      screen.getByText("The Candidate has not finished the interview yet."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Show evaluation" }),
    ).not.toBeInTheDocument();
  });

  it.each([
    ["failed", "The evaluation failed, so there is no breakdown."],
    ["pending", "The breakdown is not ready yet."],
  ] as const)(
    "explains a %s evaluation inline without a toggle",
    (status, message) => {
      const onRefresh = vi.fn();
      mount({ ...completed, status, score: null }, false, onRefresh);
      expect(screen.getByText(message)).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /evaluation/i }),
      ).not.toBeInTheDocument();
      if (status === "pending") {
        fireEvent.click(screen.getByRole("button", { name: "Check again" }));
        expect(onRefresh).toHaveBeenCalledOnce();
      } else {
        expect(
          screen.queryByRole("button", { name: "Check again" }),
        ).not.toBeInTheDocument();
      }
      expect(mocks.get).not.toHaveBeenCalled();
    },
  );

  it("shows scores immediately and groups the answer with its grading", async () => {
    mount();
    expect(
      await screen.findByText("Solid Go answers, weaker on testing."),
    ).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith(
      `/interviews/${interviewId}/report`,
      {
        signal: expect.any(AbortSignal),
      },
    );
    // The overall, the formula with the stored values, the weighted metrics and each criterion.
    expect(screen.getByTestId("overall-score")).toHaveTextContent(
      "62.00 / 100",
    );
    expect(screen.getByTestId("overall-formula")).toHaveTextContent(
      "(70.00 × 60 + 50.00 × 40) ÷ 100 = 62.00",
    );
    const metrics = screen.getByTestId("metric-list");
    expect(within(metrics).getByText("Go depth")).toBeInTheDocument();
    expect(metrics).toHaveTextContent("Weight 60.0%");
    const grading = screen.getByTestId("question-grading");
    expect(grading).toHaveTextContent("7 / 10 points");
    expect(
      within(grading).getByText("Explains the core mechanism"),
    ).toBeInTheDocument();
    expect(grading).toHaveTextContent("2 / 3 points");
    expect(grading).toHaveTextContent(
      "Names the worker but not the retry policy.",
    );
    expect(grading).not.toHaveTextContent("Metrics in this question");
    expect(grading).not.toHaveTextContent("Evidence:");
    expect(grading).not.toHaveTextContent("Why:");
    expect(
      screen.getByText("Not answered: not graded and not counted as zero."),
    ).toBeInTheDocument();
    expect(grading).toHaveTextContent("I built a queue worker.");
    expect(screen.getByText("2 questions")).toBeInTheDocument();
    expect(screen.getByText("30 min")).toBeInTheDocument();
  });

  it("says which unanswered questions counted as zero", async () => {
    mocks.get.mockImplementation((path: string) =>
      path.endsWith("/report")
        ? Promise.resolve({
            data: {
              ...report,
              data: {
                ...report.data,
                graded_questions: report.data.graded_questions.map((item) =>
                  item.status === "not_answered"
                    ? { ...item, counted_as_zero: true }
                    : item,
                ),
              },
            },
          })
        : routes(path),
    );
    mount();

    expect(
      await screen.findByTestId("unanswered-counted-zero"),
    ).toHaveTextContent("was not answered and counts as 0");
    expect(
      screen.getByText(
        "Not answered: counted as 0 points because the interview was left, stopped early or ran out of time.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Not answered: not graded and not counted as zero."),
    ).not.toBeInTheDocument();
  });

  it("surfaces the prompt-injection alert once alongside the evaluation", async () => {
    mocks.get.mockImplementation((path: string) =>
      path.endsWith("/report")
        ? Promise.resolve({
            data: {
              ...report,
              data: {
                ...report.data,
                summary_source: "ai",
                injection_flagged: true,
              },
            },
          })
        : routes(path),
    );
    mount();

    expect(await screen.findByTestId("injection-flagged")).toHaveTextContent(
      "Flagged for review",
    );
    expect(await screen.findByText("AI-generated summary")).toBeInTheDocument();
    expect(screen.getAllByTestId("injection-flagged")).toHaveLength(1);
  });

  it("labels the summary AI-generated, flags the evaluation and shows criterion feedback without repeating evidence", async () => {
    mocks.get.mockImplementation((path: string) =>
      path.endsWith("/report")
        ? Promise.resolve({
            data: {
              ...report,
              data: {
                ...report.data,
                summary_source: "ai",
                injection_flagged: true,
              },
            },
          })
        : routes(path),
    );
    mount();

    expect(await screen.findByText("AI-generated summary")).toBeInTheDocument();
    expect(screen.getByTestId("injection-flagged")).toHaveTextContent(
      "Flagged for review",
    );
    // The criterion shows its explanation without repeating the answer quote.
    const criterion = screen.getByTestId("criterion");
    expect(
      within(criterion).getByText("Names the worker but not the retry policy."),
    ).toBeInTheDocument();
    expect(
      within(criterion).queryByText("I built a queue worker."),
    ).toBeNull();
  });

  it("explains a withheld overall without inventing a score", async () => {
    mocks.get.mockImplementation((path: string) =>
      path.endsWith("/report")
        ? Promise.resolve({
            data: {
              ...report,
              data: {
                ...report.data,
                overall_score: null,
                scoring: {
                  ...report.data.scoring,
                  outcome: "withheld",
                  withheld_reason: "missing_metric_coverage",
                },
                breakdown: [
                  report.data.breakdown[0],
                  {
                    ...report.data.breakdown[1],
                    score: null,
                    question_count: 0,
                  },
                ],
              },
            },
          })
        : routes(path),
    );
    mount({ ...completed, score: null, score_outcome: "withheld" });
    expect(screen.getByText("No overall score")).toBeInTheDocument();
    expect(await screen.findByTestId("overall-withheld")).toHaveTextContent(
      "No overall score",
    );
    expect(
      screen.getByText(/No graded question assessed Communication/),
    ).toBeInTheDocument();
    expect(screen.getByTestId("scoring-outcome")).toHaveTextContent("Withheld");
    expect(screen.queryByTestId("overall-formula")).not.toBeInTheDocument();
    expect(screen.getByTestId("metric-list")).toHaveTextContent("No evidence");
  });

  it("shows no flag banner for an unflagged evaluation", async () => {
    mount();
    await screen.findByText("Solid Go answers, weaker on testing.");
    expect(screen.queryByTestId("injection-flagged")).not.toBeInTheDocument();
  });

  it("shows an evaluation error with a way to retry", async () => {
    mocks.get.mockRejectedValueOnce(failure(500));
    mount();

    expect(
      await screen.findByText("We couldn't load the evaluation. Try again."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText("Solid Go answers, weaker on testing."),
    ).toBeInTheDocument();
  });

  it("shows an inline video player as soon as the result opens", async () => {
    mount(completed, true);

    expect(
      await screen.findByLabelText("Recording", { selector: "video" }),
    ).toHaveAttribute(
      "src",
      "https://files.example.com/rec/linh.webm?signature=test",
    );
    const player = screen.getByLabelText("Recording", { selector: "video" });
    expect(player).toHaveAttribute("controls");
    expect(player).toHaveAttribute("preload", "metadata");
    expect(player).not.toHaveAttribute("autoplay");
  });

  it("shows a recording that is still processing without a link, with Check again", () => {
    const onRefresh = vi.fn();
    mount({ ...completed, record_status: "processing" }, true, onRefresh);
    expect(
      screen.getByText("The recording is still being processed."),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Recording", { selector: "video" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it("omits end reason and start/end timestamps from Overall score and notes when a purged recording was deleted", async () => {
    mount({ ...completed, end_reason: "left", record_status: "deleted" }, true);
    expect(await screen.findByText("2 questions")).toBeInTheDocument();
    expect(screen.getByText("30 min")).toBeInTheDocument();
    expect(screen.queryByText("How it ended")).not.toBeInTheDocument();
    expect(
      screen.queryByText("The Candidate left early"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Answered every question"),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('time[datetime="2026-10-20T08:00:00Z"]'),
    ).toBeNull();
    expect(
      document.querySelector('time[datetime="2026-10-20T08:30:00Z"]'),
    ).toBeNull();
    expect(
      screen.getByText("The recording was deleted after the retention period."),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Recording", { selector: "video" }),
    ).not.toBeInTheDocument();
  });

  it("shows the transcript when the result opens", async () => {
    mount(completed, true);

    const region = within(screen.getByRole("region", { name: "Transcript" }));
    expect(
      await region.findByText("Tell us about a service you built."),
    ).toBeInTheDocument();
    expect(region.getByText("I built a queue worker.")).toBeInTheDocument();
    expect(region.getByText("No answer was recorded.")).toBeInTheDocument();
    // The follow-up sits under its core question; numbering counts core questions.
    const first = region
      .getByText("Tell us about a service you built.")
      .closest("li") as HTMLElement;
    expect(
      within(first).getByText("How does it retry a failed job?"),
    ).toBeInTheDocument();
    expect(within(first).getByText("Follow-up")).toBeInTheDocument();
    const second = region
      .getByText("How do you test it?")
      .closest("li") as HTMLElement;
    expect(within(second).getByText("Question 2")).toBeInTheDocument();
  });

  it("marks an answer the Candidate edited and shows what was heard on request", async () => {
    mount(completed, true);
    const region = within(screen.getByRole("region", { name: "Transcript" }));
    const toggles = await region.findAllByRole("button", {
      name: /Edited by the candidate/,
    });
    // Only the edited one.
    expect(toggles).toHaveLength(1);
    expect(region.getByText("With back off.")).not.toBeVisible();
    fireEvent.click(toggles[0]);
    expect(region.getByText("With back off.")).toBeVisible();
    fireEvent.click(
      region.getByRole("button", { name: /Hide what was heard/ }),
    );
    expect(region.getByText("With back off.")).not.toBeVisible();
  });

  it("offers no transcript until the interview is completed", () => {
    mount({ ...completed, completed_at: null, status: "in_progress" }, true);
    expect(
      screen.getByText(
        "The transcript is available once the interview is completed.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Tell us about a service you built."),
    ).not.toBeInTheDocument();
  });

  it("applies the recruiter's custom grading colours to graded and skipped questions", async () => {
    const customReport = {
      ...report,
      data: {
        ...report.data,
        graded_questions: [
          report.data.graded_questions[0],
          {
            question_number: 2,
            status: "skipped",
            rubric_name: null,
            total: 0,
            earned: 0,
            max: 10,
            metrics: [],
            criteria: [],
          },
        ],
      },
    };
    mocks.get.mockImplementation((path: string) => {
      if (path === "/recruiter/grade-bands")
        return Promise.resolve({
          data: {
            success: true,
            data: {
              bands: [
                { up_to: 30, color: "#2563EB", label: "Needs work" },
                { up_to: 100, color: "#15803D", label: "Strong" },
              ],
              is_default: false,
            },
          },
        });
      if (path.endsWith("/report"))
        return Promise.resolve({ data: customReport });
      return routes(path);
    });

    mount(completed);

    // Graded question (7 / 10 = 70%) uses the recruiter's custom #15803D band.
    const graded = await screen.findByTestId("question-grading");
    const gradedPill = (await within(graded).findAllByTestId("grade-points"))[0];
    expect(gradedPill).toHaveAttribute("data-grade-color", "#15803D");
    expect(gradedPill).toHaveTextContent("Strong");

    // Skipped question (0 / 10 = 0%) uses the recruiter's custom #2563EB band.
    const skipped = screen.getByTestId("question-skipped");
    const skippedPill = within(skipped).getByTestId("grade-points");
    expect(skippedPill).toHaveAttribute("data-grade-color", "#2563EB");
    expect(skippedPill).toHaveTextContent("0 / 10");
    expect(skippedPill).toHaveTextContent("Needs work");

    // The "Grade colours" link to Question Bank grading settings is shown for recruiters.
    expect(
      screen.getByRole("link", { name: /grade colours/i }),
    ).toHaveAttribute("href", "/recruiter/question-bank/settings?tab=grades");
  });
});
