import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import type { AppLocale } from "@/lib/i18n/config";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AdminInterviewDetail } from "@/features/admin/interviews/components/admin-interview-detail";

const mocks = vi.hoisted(() => ({
  detail: vi.fn(),
  user: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", role: "admin" },
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: async (url: string) => ({
      data: { success: true, data: await mocks.detail(url) },
    }),
  },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));

const interviewId = "11111111-1111-4111-8111-111111111111";
const detailUrl = `/admin/interviews/${interviewId}`;

const detail = {
  id: interviewId,
  type: "recruitment",
  owner: {
    id: "22222222-2222-4222-8222-222222222222",
    name: "Alex Candidate",
    email: "alex@example.com",
  },
  job_posting: {
    id: "33333333-3333-4333-8333-333333333333",
    title: "Backend Engineer",
  },
  score: 82,
  has_report: true,
  has_recording: true,
  role_profile: {
    id: "44444444-4444-4444-8444-444444444444",
    title: "Go backend role",
  },
  application_id: "55555555-5555-4555-8555-555555555555",
  avatar: { id: "66666666-6666-4666-8666-666666666666", name: "Ava" },
  voice: null,
  question_count: 5,
  turn_count: 12,
  completed_at: "2026-11-03T10:00:00Z",
  end_reason: "left",
};

function apiError(status: number, code: string) {
  return Object.assign(new Error(code), {
    isAxiosError: true,
    response: {
      status,
      data: { success: false, error: { code, message: code } },
    },
  });
}

function renderDetail(id = interviewId, locale: AppLocale = "en") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <AdminInterviewDetail id={id} />
    </QueryClientProvider>,
    { locale },
  );
}

// The heading is visible while loading, so wait for a definition list row instead.
async function awaitDetailFields() {
  await screen.findByText("Questions", { selector: "dt" });
}

function field(label: string) {
  const term = screen.getByText(label, { selector: "dt" });
  return within(term.parentElement as HTMLElement).getByText(
    (_, element) => element?.tagName === "DD",
  );
}

describe("AdminInterviewDetail", () => {
  beforeEach(() => {
    mocks.detail.mockReset();
    mocks.detail.mockResolvedValue(detail);
  });

  it("renders the operational metadata of one interview", async () => {
    renderDetail();

    await awaitDetailFields();
    expect(
      screen.getByRole("heading", { name: "Interview session" }),
    ).toBeVisible();
    expect(mocks.detail).toHaveBeenCalledWith(detailUrl);
    expect(screen.getByText("Alex Candidate")).toBeVisible();
    expect(screen.getByText("alex@example.com")).toBeVisible();
    expect(screen.getByText("Recruitment")).toBeVisible();
    expect(field("Role Profile")).toHaveTextContent("Go backend role");
    expect(field("Job Posting")).toHaveTextContent("Backend Engineer");
    expect(field("Avatar")).toHaveTextContent("Ava");
    expect(field("Voice")).toHaveTextContent("None");
    expect(field("Questions")).toHaveTextContent("5");
    expect(field("Turns")).toHaveTextContent("12");
    expect(field("Score")).toHaveTextContent("82");
    expect(field("Report")).toHaveTextContent("Available");
    expect(field("Recording")).toHaveTextContent("Recorded");
    expect(field("How it ended")).toHaveTextContent(
      "Left early by the Candidate",
    );
  });

  it("never shows an interview, owner, application or other ID", async () => {
    const { container } = renderDetail();
    await awaitDetailFields();

    for (const id of [
      interviewId,
      detail.owner.id,
      detail.job_posting.id,
      detail.role_profile.id,
      detail.application_id,
      detail.avatar.id,
    ]) {
      expect(container).not.toHaveTextContent(id);
    }
    expect(screen.queryByText("Interview ID")).not.toBeInTheDocument();
    expect(screen.queryByText("Application ID")).not.toBeInTheDocument();
  });

  it.each([
    [{ completed_at: null, end_reason: null }, "In progress"],
    [{ end_reason: "abandoned" }, "Abandoned after a period without activity"],
    [{ end_reason: null }, "Ended (reason not recorded)"],
  ])("says how the interview ended: %o", async (over, text) => {
    mocks.detail.mockResolvedValue({ ...detail, ...over });
    renderDetail();
    await awaitDetailFields();
    expect(field("How it ended")).toHaveTextContent(text);
  });

  it("is read-only and offers no recording link, transcript or edit action", async () => {
    renderDetail();
    await awaitDetailFields();

    const actions = screen.queryAllByRole("button");
    expect(actions).toHaveLength(0);
    expect(
      screen.queryByRole("link", {
        name: /recording|transcript|audio|video|download/i,
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /edit|delete|remove|download/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to interview sessions" }),
    ).toHaveAttribute("href", "/admin/interviews");
  });

  it("drops any content field the backend might send", async () => {
    mocks.detail.mockResolvedValue({
      ...detail,
      transcript: "SECRET TRANSCRIPT TEXT",
      record_path: "recordings/secret.webm",
      answer: "SECRET ANSWER",
    });
    const { container } = renderDetail();
    await awaitDetailFields();

    expect(container).not.toHaveTextContent("SECRET TRANSCRIPT TEXT");
    expect(container).not.toHaveTextContent("recordings/secret.webm");
    expect(container).not.toHaveTextContent("SECRET ANSWER");
  });

  it("shows practice interviews without a posting or application", async () => {
    mocks.detail.mockResolvedValue({
      ...detail,
      type: "practice",
      job_posting: null,
      application_id: null,
      avatar: null,
      score: null,
      has_report: false,
      has_recording: false,
    });
    renderDetail();
    await awaitDetailFields();

    expect(screen.getByText("Practice")).toBeVisible();
    expect(field("Job Posting")).toHaveTextContent("None (practice interview)");
    expect(field("Score")).toHaveTextContent("Not scored");
    expect(field("Report")).toHaveTextContent("Not available");
    expect(field("Recording")).toHaveTextContent("Not recorded");
  });

  it("shows a not-found state with a way back for an unknown interview", async () => {
    mocks.detail.mockRejectedValue(apiError(404, "INTERVIEW_NOT_FOUND"));
    renderDetail();

    expect(
      await screen.findByRole("heading", { name: "Interview not found" }),
    ).toBeVisible();
    const emptyState = screen.getByRole("status", {
      name: "Interview not found",
    });
    expect(
      within(emptyState).getByRole("link", {
        name: "Back to interview sessions",
      }),
    ).toHaveAttribute("href", "/admin/interviews");
  });

  it("does not call the API for a malformed id", async () => {
    renderDetail("not-a-uuid");

    expect(
      await screen.findByRole("heading", { name: "Interview not found" }),
    ).toBeVisible();
    expect(mocks.detail).not.toHaveBeenCalled();
  });

  it("shows the access check when admin access is refused", async () => {
    mocks.detail.mockRejectedValue(apiError(403, "FORBIDDEN"));
    renderDetail();

    expect(
      await screen.findByRole("heading", {
        name: "Administrator access required",
      }),
    ).toBeVisible();
    expect(
      screen.getByText(/We couldn.t confirm your administrator access/),
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Interview session" }),
    ).toBeVisible();
    expect(screen.queryByText("Backend Engineer")).not.toBeInTheDocument();
  });

  it("shows a retryable error for other failures", async () => {
    mocks.detail.mockRejectedValue(apiError(500, "INTERNAL"));
    renderDetail();

    expect(
      await screen.findByText(
        "Unable to load this interview session. Please try again.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
  });

  it("renders the labels and values in Vietnamese, leaving stored names as they are", async () => {
    mocks.detail.mockResolvedValue(detail);
    renderDetail(interviewId, "vi");
    await screen.findByText("Số câu hỏi", { selector: "dt" });
    expect(
      screen.getByRole("heading", { level: 1, name: "Phiên phỏng vấn" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Tuyển dụng")).toBeVisible();
    expect(field("Tin tuyển dụng")).toHaveTextContent("Backend Engineer");
    expect(field("Hồ sơ vị trí")).toHaveTextContent("Go backend role");
    expect(field("Giọng nói")).toHaveTextContent("Không có");
    expect(field("Báo cáo")).toHaveTextContent("Có sẵn");
    expect(field("Bản ghi")).toHaveTextContent("Đã ghi âm");
  });

  it("shows the not-found state in Vietnamese", async () => {
    mocks.detail.mockRejectedValue(apiError(404, "INTERVIEW_NOT_FOUND"));
    renderDetail(interviewId, "vi");
    expect(
      await screen.findByText("Không tìm thấy phiên phỏng vấn"),
    ).toBeInTheDocument();
  });
});
