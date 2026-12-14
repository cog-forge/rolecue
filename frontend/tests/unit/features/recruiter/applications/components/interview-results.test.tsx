import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InterviewResultDetail } from "@/features/recruiter/applications/components/interview-results";
import { APPLICATION_PENDING_POLL_MS } from "@/features/recruiter/applications/utils/use-application-detail";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  search: new URLSearchParams(),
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
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => mocks.search,
  usePathname: () => "/recruiter/interview-results",
}));

const postingId = "33333333-3333-4333-8333-333333333333";
const applicationId = "44444444-4444-4444-8444-444444444444";
const interviewId = "66666666-6666-4666-8666-666666666666";

const ok = (data: unknown) => ({ data: { success: true, data } });

const detail = (
  over: Record<string, unknown> = {},
  interviewOver: Record<string, unknown> = {},
) => ({
  id: applicationId,
  job_posting_id: postingId,
  job_posting_title: "Backend Engineer",
  status: "interviewed",
  submitted_at: "2026-10-20T08:00:00Z",
  candidate: {
    id: "55555555-5555-4555-8555-000000000001",
    name: "Linh Tran",
    email: "linh@example.com",
    image: null,
  },
  interview_eligible: false,
  interview_deadline: "2026-10-21T08:00:00Z",
  reject_reason: null,
  updated_at: "2026-10-22T09:00:00Z",
  job_posting: {
    id: postingId,
    title: "Backend Engineer",
    status: "open",
    interview_slot: 5,
    cv_approvals: 2,
  },
  cv: null,
  interview: {
    id: interviewId,
    started_at: "2026-10-21T08:00:00Z",
    completed_at: "2026-10-21T08:30:00Z",
    status: "completed",
    score: 82,
    score_outcome: "complete",
    record_status: "ready",
    end_reason: "completed",
    ...interviewOver,
  },
  final_review: { opens_at: "2026-10-21T08:00:00Z", can_decide: true },
  ...over,
});

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  client.setQueryData(["auth", "me"], mocks.user);
  renderWithIntl(
    <QueryClientProvider client={client}>
      <InterviewResultDetail
        postingId={postingId}
        applicationId={applicationId}
      />
    </QueryClientProvider>,
  );
  return client;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockReset();
  mocks.post.mockReset();
  mocks.search = new URLSearchParams();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("InterviewResultDetail", () => {
  it("keeps stored hiring advice and displays reject_reason after a rejection decision", async () => {
    mocks.get.mockImplementation((url: string) => {
      if (url === "/recruiter/applications")
        return Promise.resolve(
          ok({ items: [], pagination: { limit: 20, offset: 0, total: 0 } }),
        );
      if (url.endsWith("/ai-advice"))
        return Promise.resolve(
          ok({
            available: true,
            advice: {
              application_id: applicationId,
              verdict: "no_hire",
              confidence: 0.25,
              summary: "Weak distributed systems depth.",
              strengths: [],
              concerns: ["Could not explain retries."],
              explanation_source: "model",
              source: "ai",
              generated_at: "2026-10-22T09:00:00Z",
            },
          }),
        );
      if (url.endsWith("/video-analysis"))
        return Promise.resolve(ok({ available: false, analysis: null }));
      if (url.endsWith("/recording"))
        return Promise.resolve(
          ok({
            record_status: "ready",
            url: "https://files.example.test/rec.webm",
            expires_at: "2099-01-01T00:00:00Z",
          }),
        );
      if (url.endsWith("/transcript"))
        return Promise.resolve(ok({ turns: [] }));
      if (url.endsWith("/report"))
        return Promise.resolve(
          ok({
            interview_id: interviewId,
            type: "recruitment",
            status: "completed",
            overall_score: 52,
            started_at: "2026-10-21T08:00:00Z",
            completed_at: "2026-10-21T08:30:00Z",
            summary: "Needs stronger fundamentals.",
            scoring: null,
            breakdown: null,
            questions: null,
            graded_questions: null,
          }),
        );
      return Promise.resolve(
        ok(
          detail({
            status: "rejected",
            reject_reason: "Missing system design depth",
          }),
        ),
      );
    });

    mount();
    expect(
      await screen.findByTestId("result-reject-reason"),
    ).toHaveTextContent("Missing system design depth");
    expect(
      await screen.findByText("AI suggests: do not hire"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Weak distributed systems depth."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Approve application" }),
    ).not.toBeInTheDocument();
  });

  it("auto-polls while recording is processing or evaluation is pending, and stops once settled", async () => {
    vi.useFakeTimers();
    let detailCalls = 0;
    mocks.get.mockImplementation((url: string) => {
      if (url === "/recruiter/applications")
        return Promise.resolve(
          ok({ items: [], pagination: { limit: 20, offset: 0, total: 0 } }),
        );
      if (url.endsWith("/ai-advice"))
        return Promise.resolve(ok({ available: false, advice: null }));
      if (url.endsWith("/video-analysis"))
        return Promise.resolve(ok({ available: false, analysis: null }));
      if (url.endsWith("/recording"))
        return Promise.resolve(
          ok({
            record_status: "ready",
            url: "https://files.example.test/rec.webm",
            expires_at: "2099-01-01T00:00:00Z",
          }),
        );
      if (url.endsWith("/transcript"))
        return Promise.resolve(ok({ turns: [] }));
      if (url.endsWith("/report"))
        return Promise.resolve(
          ok({
            interview_id: interviewId,
            type: "recruitment",
            status: "completed",
            overall_score: 82,
            started_at: "2026-10-21T08:00:00Z",
            completed_at: "2026-10-21T08:30:00Z",
            summary: "Solid.",
            scoring: null,
            breakdown: null,
            questions: null,
            graded_questions: null,
          }),
        );
      if (url === `/job-postings/${postingId}/applications/${applicationId}`) {
        detailCalls += 1;
        if (detailCalls === 1) {
          return Promise.resolve(
            ok(
              detail(
                {},
                { status: "pending", score: null, record_status: "processing" },
              ),
            ),
          );
        }
        return Promise.resolve(
          ok(
            detail(
              {},
              { status: "completed", score: 82, record_status: "ready" },
            ),
          ),
        );
      }
      return Promise.reject(new Error(`unexpected GET ${url}`));
    });

    mount();
    // Flush initial async queries and TanStack Query's notification batching.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(detailCalls).toBe(1);
    expect(
      screen.getByText("The recording is still being processed."),
    ).toBeInTheDocument();

    // Advance one poll interval: transitions to ready + completed.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(APPLICATION_PENDING_POLL_MS);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(detailCalls).toBe(2);
    expect(screen.getByText("Evaluated")).toBeInTheDocument();

    // Advancing further must NOT poll again once settled.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(APPLICATION_PENDING_POLL_MS * 3);
    });
    expect(detailCalls).toBe(2);
  });
});
