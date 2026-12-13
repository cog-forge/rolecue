import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminLimitRequests } from "@/features/admin/question-bank/components/admin-limit-requests";
import { LimitRequestControls } from "@/features/recruiter/question-bank-v2/components/limit-request";
import type { LimitRequest } from "@/features/recruiter/question-bank-v2/api/types";
import { renderWithProviders, USER } from "./fixtures";

const mocks = vi.hoisted(() => ({
  mine: vi.fn(),
  send: vi.fn(),
  cancel: vi.fn(),
  adminList: vi.fn(),
  decide: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.success, error: mocks.error },
}));
vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", async (orig) => ({
  ...(await orig<
    typeof import("@/features/recruiter/question-bank-v2/api/qbank2")
  >()),
  myLimitRequests: mocks.mine,
  requestLimit: mocks.send,
  cancelLimitRequest: mocks.cancel,
  adminLimitRequests: mocks.adminList,
  adminDecideLimitRequest: mocks.decide,
}));

const req = (over: Partial<LimitRequest> = {}): LimitRequest => ({
  id: "r1",
  owner_id: "o1",
  owner_name: "Dana Recruiter",
  owner_email: "dana@example.com",
  key: "qbank.max_active_questions",
  current_limit: 100,
  requested_value: 500,
  reason: "A new hiring round",
  status: "pending",
  granted_value: null,
  decision_note: null,
  decided_at: null,
  created_at: "2026-12-01T10:00:00Z",
  usage: 98,
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe("recruiter: request a higher limit", () => {
  it("sends a request with the value and the reason", async () => {
    mocks.mine.mockResolvedValue([]);
    mocks.send.mockResolvedValue(req());
    renderWithProviders(<LimitRequestControls limit={100} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Request more" }),
    );
    const dialog = await screen.findByRole("dialog");
    const send = within(dialog).getByRole("button", { name: "Send request" });
    expect(send).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("New limit you need"), {
      target: { value: "80" },
    });
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Ask for more than 100.",
    );
    fireEvent.change(within(dialog).getByLabelText("New limit you need"), {
      target: { value: "500" },
    });
    fireEvent.change(within(dialog).getByLabelText("Why do you need more?"), {
      target: { value: "A new hiring round" },
    });
    expect(send).toBeEnabled();
    fireEvent.click(send);
    await waitFor(() =>
      expect(mocks.send).toHaveBeenCalledWith({
        key: "qbank.max_active_questions",
        value: 500,
        reason: "A new hiring round",
      }),
    );
    await waitFor(() => expect(mocks.success).toHaveBeenCalled());
  });

  it("shows an open request instead of the button, and withdraws it", async () => {
    mocks.mine.mockResolvedValue([req()]);
    mocks.cancel.mockResolvedValue(req({ status: "cancelled" }));
    renderWithProviders(<LimitRequestControls limit={100} />);
    expect(
      await screen.findByText("Request for 500 is waiting for review"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Request more" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(mocks.cancel).toHaveBeenCalledWith("r1"));
  });

  it("shows why the last request was declined and allows a new one", async () => {
    mocks.mine.mockResolvedValue([
      req({
        status: "rejected",
        decision_note: "Please archive old questions",
      }),
    ]);
    renderWithProviders(<LimitRequestControls limit={100} />);
    expect(
      await screen.findByText(
        "Your last request was declined: Please archive old questions",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Request more" }),
    ).toBeInTheDocument();
  });
});

describe("admin: limit requests", () => {
  it("lists open requests with the account, usage and reason", async () => {
    mocks.adminList.mockResolvedValue({ requests: [req()], total: 1 });
    renderWithProviders(<AdminLimitRequests />);
    expect(await screen.findByText("Dana Recruiter")).toBeInTheDocument();
    expect(screen.getByText("98 in use now")).toBeInTheDocument();
    expect(screen.getByText("A new hiring round")).toBeInTheDocument();
    expect(mocks.adminList).toHaveBeenCalledWith("pending", 0, 20);
  });

  it("approves with a different value", async () => {
    mocks.adminList.mockResolvedValue({ requests: [req()], total: 1 });
    mocks.decide.mockResolvedValue(req({ status: "approved" }));
    renderWithProviders(<AdminLimitRequests />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("New limit")).toHaveValue(500);
    fireEvent.change(within(dialog).getByLabelText("New limit"), {
      target: { value: "300" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Approve" }));
    await waitFor(() =>
      expect(mocks.decide).toHaveBeenCalledWith("r1", {
        approve: true,
        granted_value: 300,
        note: undefined,
      }),
    );
  });

  it("will not decline without a reason", async () => {
    mocks.adminList.mockResolvedValue({ requests: [req()], total: 1 });
    mocks.decide.mockResolvedValue(req({ status: "rejected" }));
    renderWithProviders(<AdminLimitRequests />);
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Decline" });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Reason/), {
      target: { value: "Archive old questions first" },
    });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(mocks.decide).toHaveBeenCalledWith("r1", {
        approve: false,
        granted_value: undefined,
        note: "Archive old questions first",
      }),
    );
  });

  it("switches the filter and shows a friendly empty state", async () => {
    mocks.adminList.mockResolvedValue({ requests: [], total: 0 });
    renderWithProviders(<AdminLimitRequests />);
    expect(await screen.findByText("No open requests.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Declined" }));
    await waitFor(() =>
      expect(mocks.adminList).toHaveBeenCalledWith("rejected", 0, 20),
    );
  });
});
