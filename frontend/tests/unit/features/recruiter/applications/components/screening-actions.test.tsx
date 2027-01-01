import { beforeEach, describe, expect, it, vi } from "vitest";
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
import { ScreeningActions } from "@/features/recruiter/applications/components/screening-actions";
import type { ApplicationDetail } from "@/features/recruiter/applications/schemas/application-detail-schema";

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  toast: vi.fn(),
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
vi.mock("@/lib/api/client", () => ({ apiClient: { post: mocks.post } }));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));
vi.mock("goey-toast", () => ({ gooeyToast: { success: mocks.toast } }));

const postingId = "33333333-3333-4333-8333-333333333333";
const applicationId = "44444444-4444-4444-8444-000000000001";
const detailKey = [
  "recruiter-applications",
  mocks.user.id,
  "detail",
  postingId,
  applicationId,
];

const application = (
  over: Partial<ApplicationDetail> = {},
): ApplicationDetail => ({
  id: applicationId,
  job_posting_id: postingId,
  job_posting_title: "Backend Engineer",
  status: "pending",
  submitted_at: "2026-10-20T08:00:00Z",
  candidate: {
    id: "55555555-5555-4555-8555-000000000001",
    name: "Linh Tran",
    email: "linh@example.com",
    image: null,
  },
  interview_eligible: false,
  interview_deadline: null,
  reject_reason: null,
  updated_at: "2026-10-20T08:00:00Z",
  job_posting: {
    id: postingId,
    title: "Backend Engineer",
    status: "open",
    interview_slot: 5,
    cv_approvals: 1,
    interview_window_hours: 24,
  },
  cv: null,
  ...over,
});
const screening = (over: Record<string, unknown> = {}) => ({
  data: {
    success: true,
    data: {
      id: applicationId,
      job_posting_id: postingId,
      status: "interview_eligible",
      interview_deadline: "2099-01-01T08:00:00Z",
      reject_reason: null,
      updated_at: "2026-10-24T09:00:00Z",
      job_posting_status: "open",
      ...over,
    },
  },
});
function failure(status: number, code: string, message = "boom") {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "Error",
    data: { success: false, error: { code, message } },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}
const onDecided = vi.fn();
// Approve opens the confirmation; the approval is sent from there.
async function confirmApproval() {
  fireEvent.click(screen.getByRole("button", { name: "Approve CV" }));
  fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: "Confirm approval",
    }),
  );
}

function mount(app: ApplicationDetail = application()) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
  client.setQueryData(["auth", "me"], mocks.user);
  client.setQueryData(detailKey, app);
  renderWithIntl(
    <QueryClientProvider client={client}>
      <ScreeningActions
        postingId={postingId}
        applicationId={applicationId}
        application={app}
        onDecided={onDecided}
      />
    </QueryClientProvider>,
  );
  return client;
}

const approvePath = `/job-postings/${postingId}/applications/${applicationId}/approve-cv`;
const rejectPath = `/job-postings/${postingId}/applications/${applicationId}/reject-cv`;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.post.mockReset();
});

describe("ScreeningActions", () => {
  it("confirms an approval, writes the new state and reports the decision", async () => {
    mocks.post.mockResolvedValue(screening());
    const client = mount();
    fireEvent.click(screen.getByRole("button", { name: "Approve CV" }));
    expect(mocks.post).not.toHaveBeenCalled();
    fireEvent.click(
      within(
        await screen.findByRole("dialog", { name: "Approve this CV?" }),
      ).getByRole("button", { name: "Confirm approval" }),
    );

    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocks.post).toHaveBeenCalledWith(approvePath, {});
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith("CV approved"),
    );
    expect(client.getQueryData<ApplicationDetail>(detailKey)?.status).toBe(
      "interview_eligible",
    );
    expect(onDecided).toHaveBeenCalledWith("approved");
  });

  it("says what taking the last interview slot also does", async () => {
    mocks.post.mockResolvedValue(
      screening({ job_posting_status: "intake_closed" }),
    );
    const last = application();
    mount({
      ...last,
      job_posting: {
        ...last.job_posting,
        interview_slot: 2,
        cv_approvals: 1,
        interview_window_hours: 24,
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve CV" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Approve the last interview slot?",
    });
    expect(dialog).toHaveTextContent(/other pending CVs are rejected/);
    expect(dialog).toHaveTextContent(/24 hours to complete/);
    expect(mocks.post).not.toHaveBeenCalled();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Confirm approval" }),
    );
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(onDecided).toHaveBeenCalledWith("approved");
  });

  it("rejects without a reason when the field is empty", async () => {
    mocks.post.mockResolvedValue(
      screening({ status: "rejected", reject_reason: null }),
    );
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Reject CV" }));
    fireEvent.click(
      within(
        await screen.findByRole("dialog", { name: "Reject this CV?" }),
      ).getByRole("button", { name: "Reject CV" }),
    );

    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(1));
    expect(mocks.post).toHaveBeenCalledWith(rejectPath, {});
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith("CV rejected"),
    );
    expect(onDecided).toHaveBeenCalledWith("rejected");
  });

  it("sends the trimmed reason", async () => {
    mocks.post.mockResolvedValue(
      screening({ status: "rejected", reject_reason: "Missing Go experience" }),
    );
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Reject CV" }));
    fireEvent.change(await screen.findByLabelText(/Reason for the candidate/), {
      target: { value: "  Missing Go experience  " },
    });
    fireEvent.click(
      within(
        await screen.findByRole("dialog", { name: "Reject this CV?" }),
      ).getByRole("button", { name: "Reject CV" }),
    );

    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith(rejectPath, {
        reject_reason: "Missing Go experience",
      }),
    );
  });

  it("blocks a reason of 501 characters and allows 500", async () => {
    mocks.post.mockResolvedValue(screening({ status: "rejected" }));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Reject CV" }));
    const reason = await screen.findByLabelText(/Reason for the candidate/);

    fireEvent.change(reason, { target: { value: "a".repeat(501) } });
    fireEvent.click(
      within(
        await screen.findByRole("dialog", { name: "Reject this CV?" }),
      ).getByRole("button", { name: "Reject CV" }),
    );
    expect(
      await screen.findByText("Keep the reason to 500 characters or fewer."),
    ).toBeInTheDocument();
    expect(mocks.post).not.toHaveBeenCalled();

    fireEvent.change(reason, { target: { value: "a".repeat(500) } });
    fireEvent.click(
      within(
        await screen.findByRole("dialog", { name: "Reject this CV?" }),
      ).getByRole("button", { name: "Reject CV" }),
    );
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(1));
    expect(mocks.post).toHaveBeenCalledWith(rejectPath, {
      reject_reason: "a".repeat(500),
    });
  });

  it("shows the capacity message and reloads the detail when the slots are full", async () => {
    mocks.post.mockRejectedValue(failure(409, "INTERVIEW_CAPACITY_FULL"));
    const client = mount();
    await confirmApproval();

    expect(
      await screen.findByText(
        "All interview slots for this posting are already taken.",
      ),
    ).toBeInTheDocument();
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it("keeps the failure message visible once the reload shows the Application decided", async () => {
    mocks.post.mockRejectedValue(failure(409, "APPLICATION_NOT_PENDING"));
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    client.setQueryData(["auth", "me"], mocks.user);
    const tree = (app: ApplicationDetail) => (
      <QueryClientProvider client={client}>
        <ScreeningActions
          postingId={postingId}
          applicationId={applicationId}
          application={app}
        />
      </QueryClientProvider>
    );
    const view = renderWithIntl(tree(application()));
    fireEvent.click(screen.getByRole("button", { name: "Reject CV" }));
    fireEvent.click(
      within(
        await screen.findByRole("dialog", { name: "Reject this CV?" }),
      ).getByRole("button", { name: "Reject CV" }),
    );
    await screen.findByText(/already been decided/);

    view.rerender(tree(application({ status: "rejected" })));

    expect(screen.getByText(/already been decided/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reject CV" }),
    ).not.toBeInTheDocument();
  });

  it("says intake closed first when an approve loses to an intake close", async () => {
    mocks.post.mockRejectedValue(failure(409, "APPLICATION_NOT_PENDING"));
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    client.setQueryData(["auth", "me"], mocks.user);
    const tree = (app: ApplicationDetail) => (
      <QueryClientProvider client={client}>
        <ScreeningActions
          postingId={postingId}
          applicationId={applicationId}
          application={app}
        />
      </QueryClientProvider>
    );
    const view = renderWithIntl(tree(application()));
    await confirmApproval();
    await screen.findByText(/already been decided/);

    const closed = application({ status: "rejected" });
    view.rerender(
      tree({
        ...closed,
        job_posting: { ...closed.job_posting, status: "intake_closed" },
      }),
    );

    expect(
      screen.getByText(
        "Intake closed first, so this CV was rejected automatically.",
      ),
    ).toBeInTheDocument();
  });

  it("sends one approval for a double click", async () => {
    mocks.post.mockReturnValue(new Promise(() => {}));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Approve CV" }));
    const confirm = within(await screen.findByRole("dialog")).getByRole(
      "button",
      { name: "Confirm approval" },
    );
    // Both clicks land before the button is re-rendered as disabled.
    act(() => {
      confirm.click();
      confirm.click();
    });
    await waitFor(() => expect(mocks.post).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledTimes(1);
  });

  it("reloads the detail when the Application was already decided", async () => {
    mocks.post.mockRejectedValue(failure(409, "APPLICATION_NOT_PENDING"));
    const client = mount();
    fireEvent.click(screen.getByRole("button", { name: "Reject CV" }));
    fireEvent.click(
      within(
        await screen.findByRole("dialog", { name: "Reject this CV?" }),
      ).getByRole("button", { name: "Reject CV" }),
    );

    expect(
      await screen.findByText(
        "This application has already been decided. Refresh to see its current status.",
      ),
    ).toBeInTheDocument();
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);
  });

  it("re-checks the session when access is denied", async () => {
    mocks.post.mockRejectedValue(failure(403, "FORBIDDEN"));
    const client = mount();
    await confirmApproval();

    await waitFor(() =>
      expect(client.getQueryState(["auth", "me"])?.isInvalidated).toBe(true),
    );
  });

  it("tells the recruiter before approving that approval gives the posting's interview window", () => {
    mount();
    expect(
      screen.getByText(/Approving gives the candidate 24 hours/),
    ).toBeInTheDocument();
  });

  it("omits the redundant interview slots held explanation under Approve CV", () => {
    mount();
    expect(screen.queryByText(/interview slots held/i)).not.toBeInTheDocument();
  });

  it("disables Reject CV while Approve CV is pending", async () => {
    let finish: (value: unknown) => void = () => {};
    mocks.post.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    mount();
    await confirmApproval();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Approve CV", hidden: true }),
      ).toBeDisabled(),
    );
    expect(
      screen.getByRole("button", { name: "Reject CV", hidden: true }),
    ).toBeDisabled();
    finish(screening());
    await waitFor(() => expect(onDecided).toHaveBeenCalledWith("approved"));
  });

  it.each([
    [
      "INTERVIEW_CAPACITY_NOT_FUNDED",
      "Interview capacity is not funded for this posting.",
    ],
    ["APPLICATION_NOT_FOUND", "This application could not be found."],
  ])(
    "invalidates the detail query when screening fails with %s",
    async (code, message) => {
      mocks.post.mockRejectedValue(failure(409, code));
      const client = mount();
      await confirmApproval();
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);
    },
  );
});
