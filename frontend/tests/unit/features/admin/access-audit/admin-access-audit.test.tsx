import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AdminAccessAudit } from "@/features/admin/access-audit/components/admin-access-audit";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  user: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", role: "admin" },
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: async (_url: string, options: { params?: unknown }) => ({
      data: { success: true, data: await mocks.list(options.params) },
    }),
  },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));

const recruiterId = "11111111-1111-4111-8111-111111111111";
const applicationId = "22222222-2222-4222-8222-222222222222";
const interviewId = "33333333-3333-4333-8333-333333333333";

const entry = (id: string, action: string, over: object = {}) => ({
  id,
  recruiter_id: recruiterId,
  application_id: applicationId,
  interview_id: interviewId,
  action,
  created_at: "2026-11-05T08:00:00Z",
  recruiter_name: "Riley Recruiter",
  recruiter_email: "riley@example.com",
  candidate_name: "Casey Candidate",
  job_posting_title: "Backend Engineer",
  ...over,
});

function renderScreen(locale: "en" | "vi" = "en") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <AdminAccessAudit />
    </QueryClientProvider>,
    { locale },
  );
}

describe("AdminAccessAudit", () => {
  beforeEach(() => {
    mocks.list.mockReset();
    mocks.list.mockResolvedValue({
      items: [
        entry("44444444-4444-4444-8444-444444444444", "transcript_view"),
        entry("55555555-5555-4555-8555-555555555555", "recording_view"),
      ],
      total: 2,
      page: 1,
      page_size: 20,
    });
  });

  it("lists who read what and when, by name, without showing any ID", async () => {
    const { container } = renderScreen();
    const table = await screen.findByRole("table", {
      name: "Recruiter access audit",
    });
    expect(within(table).getAllByText("Riley Recruiter")).toHaveLength(2);
    expect(within(table).getAllByText("riley@example.com")).toHaveLength(2);
    expect(within(table).getAllByText("Casey Candidate")).toHaveLength(2);
    expect(within(table).getAllByText("Backend Engineer")).toHaveLength(2);
    expect(within(table).getByText("Read a transcript")).toBeVisible();
    expect(within(table).getByText("Opened a recording")).toBeVisible();
    expect(screen.getByText("2 entries")).toBeVisible();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    for (const id of [recruiterId, applicationId, interviewId]) {
      expect(container).not.toHaveTextContent(id);
    }
    expect(mocks.list).toHaveBeenCalledWith({ page: 1, page_size: 20 });
  });

  it("filters by the recruiter or candidate picked in a row, and removes the filter", async () => {
    renderScreen();
    const table = await screen.findByRole("table");
    expect(
      screen.queryByText(/Select a recruiter or a candidate in the list/),
    ).not.toBeInTheDocument();

    fireEvent.click(
      within(table).getAllByRole("button", {
        name: "Show only entries by Riley Recruiter",
      })[0],
    );
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({
        page: 1,
        page_size: 20,
        recruiter_id: recruiterId,
      }),
    );
    expect(
      await screen.findByText("Recruiter: Riley Recruiter"),
    ).toBeInTheDocument();

    fireEvent.click(
      within(await screen.findByRole("table")).getAllByRole("button", {
        name: "Show only entries about Casey Candidate",
      })[0],
    );
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({
        page: 1,
        page_size: 20,
        recruiter_id: recruiterId,
        application_id: applicationId,
      }),
    );
    expect(
      await screen.findByText("Candidate: Casey Candidate"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Remove the recruiter filter" }),
    );
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({
        page: 1,
        page_size: 20,
        application_id: applicationId,
      }),
    );
    await waitFor(() =>
      expect(screen.queryByText("Recruiter: Riley Recruiter")).toBeNull(),
    );
  });

  it("says so when a name no longer exists instead of showing an ID", async () => {
    mocks.list.mockResolvedValue({
      items: [
        entry("44444444-4444-4444-8444-444444444444", "recording_view", {
          recruiter_name: null,
          recruiter_email: null,
          candidate_name: null,
          job_posting_title: null,
        }),
      ],
      total: 1,
      page: 1,
      page_size: 20,
    });
    const { container } = renderScreen();
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Deleted account")).toBeVisible();
    expect(within(table).getByText("Unknown candidate")).toBeVisible();
    expect(within(table).getByText("Job posting removed")).toBeVisible();
    expect(container).not.toHaveTextContent(recruiterId);
  });

  it("pages forward and requests the next page", async () => {
    mocks.list.mockResolvedValue({
      items: [entry("44444444-4444-4444-8444-444444444444", "recording_view")],
      total: 45,
      page: 1,
      page_size: 20,
    });
    renderScreen();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({ page: 2, page_size: 20 }),
    );
  });

  it("shows an empty state", async () => {
    mocks.list.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 20,
    });
    renderScreen();
    expect(await screen.findByText("No access recorded yet")).toBeVisible();
  });

  it("hides the audit when the API refuses the caller", async () => {
    mocks.list.mockRejectedValue(
      Object.assign(new Error("forbidden"), {
        isAxiosError: true,
        response: { status: 403, data: { success: false } },
      }),
    );
    renderScreen();
    expect(
      await screen.findByText(/couldn't confirm your administrator access/),
    ).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("reads an older API response without names", async () => {
    mocks.list.mockResolvedValue({
      items: [
        {
          id: "44444444-4444-4444-8444-444444444444",
          recruiter_id: recruiterId,
          application_id: applicationId,
          interview_id: interviewId,
          action: "recording_view",
          created_at: "2026-11-05T08:00:00Z",
        },
      ],
      total: 1,
      page: 1,
      page_size: 20,
    });
    renderScreen();
    expect(await screen.findByText("Deleted account")).toBeVisible();
  });

  it("speaks Vietnamese", async () => {
    renderScreen("vi");
    expect(
      await screen.findByRole("heading", { name: "Nhật ký truy cập" }),
    ).toBeVisible();
    expect(await screen.findAllByText("Riley Recruiter")).not.toHaveLength(0);
    expect(await screen.findByText("Đã đọc bản ghi lời thoại")).toBeVisible();
  });

  it("offers a Clear filters action in the filtered empty state", async () => {
    mocks.list
      .mockResolvedValueOnce({
        items: [
          entry("44444444-4444-4444-8444-444444444444", "transcript_view"),
        ],
        total: 1,
        page: 1,
        page_size: 20,
      })
      .mockResolvedValueOnce({
        items: [],
        total: 0,
        page: 1,
        page_size: 20,
      })
      .mockResolvedValueOnce({
        items: [
          entry("44444444-4444-4444-8444-444444444444", "transcript_view"),
        ],
        total: 1,
        page: 1,
        page_size: 20,
      });

    renderScreen();
    const table = await screen.findByRole("table");
    fireEvent.click(
      within(table).getByRole("button", {
        name: "Show only entries by Riley Recruiter",
      }),
    );

    expect(await screen.findByText("No matching entries")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));

    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith({ page: 1, page_size: 20 }),
    );
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });
});
