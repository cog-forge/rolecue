import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { HiringAdvice } from "@/features/recruiter/applications/components/hiring-advice";
import type { ApplicationInterview } from "@/features/recruiter/applications/schemas/application-detail-schema";

vi.hoisted(() => {
  process.env.TZ = "Asia/Ho_Chi_Minh";
});

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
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
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: mocks.get, post: mocks.post },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));

const postingId = "33333333-3333-4333-8333-333333333333";
const applicationId = "44444444-4444-4444-8444-444444444444";
const advicePath = `/job-postings/${postingId}/applications/${applicationId}/ai-advice`;

const interview = (
  over: Partial<ApplicationInterview> = {},
): ApplicationInterview => ({
  id: "66666666-6666-4666-8666-666666666666",
  started_at: "2026-10-20T08:00:00Z",
  completed_at: "2026-10-20T08:30:00Z",
  status: "completed",
  score: 82,
  score_outcome: "complete",
  record_status: "none",
  end_reason: "completed",
  ...over,
});

const advice = (over: Record<string, unknown> = {}) => ({
  application_id: applicationId,
  verdict: "hire",
  confidence: 0.73,
  summary: "Strong design answers, thin on testing.",
  strengths: ["Named a real trade-off."],
  concerns: ["Little evidence of testing."],
  explanation_source: "model",
  source: "ai",
  generated_at: "2026-10-22T09:00:00Z",
  ...over,
});

const state = (available: boolean, stored: unknown = null) => ({
  data: { success: true, data: { available, advice: stored } },
});

function failure(status: number, code: string) {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "Error",
    data: { success: false, error: { code, message: "boom" } },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

function mount(
  info: ApplicationInterview | null = interview(),
  readOnly = false,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  renderWithIntl(
    <QueryClientProvider client={client}>
      <HiringAdvice
        postingId={postingId}
        applicationId={applicationId}
        interview={info}
        readOnly={readOnly}
      />
    </QueryClientProvider>,
  );
  return client;
}

async function askAndConfirm() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Decide with AI" }),
  );
  const dialog = await screen.findByRole("dialog", {
    name: "Get AI hiring advice?",
  });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Get AI advice" }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockReset();
  mocks.post.mockReset();
});

describe("HiringAdvice", () => {
  it("reads the stored state on mount and never asks the models by itself", async () => {
    mocks.get.mockResolvedValue(state(true));
    mount();
    await screen.findByRole("button", { name: "Decide with AI" });
    expect(mocks.get).toHaveBeenCalledWith(advicePath, expect.anything());
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("shows nothing when the server has the feature off", async () => {
    mocks.get.mockResolvedValue(state(false));
    mount();
    await waitFor(() => expect(mocks.get).toHaveBeenCalled());
    expect(screen.queryByText("AI hiring advice")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Decide with AI" }),
    ).not.toBeInTheDocument();
  });

  it("shows nothing when reading the state fails", async () => {
    mocks.get.mockRejectedValue(failure(500, "INTERNAL_ERROR"));
    mount();
    await waitFor(() => expect(mocks.get).toHaveBeenCalled());
    expect(screen.queryByText("AI hiring advice")).not.toBeInTheDocument();
  });

  it("keeps the button disabled until the interview has a score", async () => {
    mocks.get.mockResolvedValue(state(true));
    mount(interview({ status: "pending", score: null }));
    const button = await screen.findByRole("button", {
      name: "Decide with AI",
    });
    expect(button).toBeDisabled();
    expect(
      screen.getByText(/Available once the interview has a completed/),
    ).toBeInTheDocument();
    fireEvent.click(button);
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("asks for confirmation naming daily AI usage before calling the models and cancels cleanly", async () => {
    mocks.get.mockResolvedValue(state(true));
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Decide with AI" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Get AI hiring advice?",
    });
    expect(dialog).toHaveTextContent(/daily AI usage/);
    expect(mocks.post).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("asks only when the Recruiter confirms, then shows the advice", async () => {
    mocks.get.mockResolvedValue(state(true));
    mocks.post.mockResolvedValue({ data: { success: true, data: advice() } });
    mount();
    await askAndConfirm();

    expect(await screen.findByText("AI suggests: hire")).toBeInTheDocument();
    expect(mocks.post).toHaveBeenCalledTimes(1);
    expect(mocks.post.mock.calls[0][0]).toBe(advicePath);
    expect(screen.getByText("Hire probability 73%")).toBeInTheDocument();
    expect(
      screen.getByText("Strong design answers, thin on testing."),
    ).toBeInTheDocument();
    expect(screen.getByText("Named a real trade-off.")).toBeInTheDocument();
    expect(screen.getByText("Little evidence of testing.")).toBeInTheDocument();
    expect(screen.getByText(/the final decision is yours/)).toBeInTheDocument();
    // The button is gone: the advice is stored and asking again would only return it.
    expect(
      screen.queryByRole("button", { name: "Decide with AI" }),
    ).not.toBeInTheDocument();
  });

  it("shows stored advice straight away, without a button", async () => {
    mocks.get.mockResolvedValue(
      state(
        true,
        advice({
          verdict: "no_hire",
          confidence: 0.31,
          strengths: [],
          explanation_source: "scores",
        }),
      ),
    );
    mount();
    expect(
      await screen.findByText("AI suggests: do not hire"),
    ).toBeInTheDocument();
    expect(screen.getByText("Hire probability 31%")).toBeInTheDocument();
    expect(screen.queryByText("Strengths")).not.toBeInTheDocument();
    expect(screen.getByText("Concerns")).toBeInTheDocument();
    expect(
      screen.getByText(/The AI writer was unavailable/),
    ).toBeInTheDocument();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("disables the button while asking and shows the busy state", async () => {
    mocks.get.mockResolvedValue(state(true));
    let finish: (value: unknown) => void = () => {};
    mocks.post.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    mount();
    await askAndConfirm();
    const busy = await screen.findByRole("button", { name: "Asking AI…" });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute("aria-busy", "true");
    finish({ data: { success: true, data: advice() } });
    await screen.findByText("AI suggests: hire");
  });

  it.each([
    [
      "AI_SERVICE_BUSY",
      503,
      "The AI service is busy. Try again in a few minutes.",
    ],
    [
      "LLM_BUDGET_EXCEEDED",
      429,
      "You've reached today's limit for AI-powered actions. It resets at midnight UTC.",
    ],
    [
      "INTERVIEW_NOT_COMPLETED",
      409,
      "Available once the interview has a completed evaluation with a score.",
    ],
  ])(
    "shows a plain message for %s and keeps the button",
    async (code, status, message) => {
      mocks.get.mockResolvedValue(state(true));
      mocks.post.mockRejectedValue(failure(status, code));
      mount();
      await askAndConfirm();
      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(
        screen.getByRole("button", { name: "Decide with AI" }),
      ).toBeEnabled();
    },
  );

  it("shows stored advice in readOnly mode after a decision, but hides the request button when none was generated", async () => {
    mocks.get.mockResolvedValue(state(true, advice()));
    mount(interview(), true);
    expect(await screen.findByText("AI suggests: hire")).toBeInTheDocument();

    mocks.get.mockResolvedValue(state(true, null));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { container } = renderWithIntl(
      <QueryClientProvider client={client}>
        <HiringAdvice
          postingId={postingId}
          applicationId={applicationId}
          interview={interview()}
          readOnly
        />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
    expect(container).toBeEmptyDOMElement();
  });
});
