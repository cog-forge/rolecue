import { it, expect, vi } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import { LimitRequests, QuotaDialog } from "@/features/quota/quota-dialog";
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => ({ id: "test" }),
}));
const post = vi.hoisted(() => vi.fn());
const pending = vi.hoisted(() => ({ value: true }));
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    post,
    get: async () => ({
      data: {
        data: {
          limits: { daily_ai_actions_limit: 100 },
          requests: [
            {
              ...(pending.value ? {} : { approved: 100 }),
              id: "request",
              key: "daily_ai_actions_limit",
              status: pending.value ? "pending" : "approved",
              current: 100,
              requested: 150,
              reason: "More interviews",
              note: "",
              created: "2026-01-01T00:00:00Z",
            },
          ],
        },
      },
    }),
  },
}));
it("shows a pending request instead of a duplicate form", async () => {
  renderWithIntl(
    <QueryClientProvider client={new QueryClient()}>
      <QuotaDialog />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button"));
  expect(await screen.findByText("More interviews")).toBeVisible();
  expect(screen.queryByRole("spinbutton")).toBeNull();
});

it("requires a note to reject and sends the admin decision", async () => {
  post.mockReset();
  renderWithIntl(
    <QueryClientProvider client={new QueryClient()}>
      <LimitRequests />
    </QueryClientProvider>,
  );
  const reject = await screen.findByRole("button", { name: "Reject" });
  fireEvent.click(reject);
  expect(await screen.findByRole("alert")).toHaveTextContent("Enter a reason.");
  expect(post).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Need details" },
  });
  fireEvent.click(reject);
  // The decision is read back before it is sent.
  expect(await screen.findByText("Reject this request?")).toBeVisible();
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole("button", { name: "Reject" }).at(-1)!);
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/admin/quota-requests/request/decision",
      { approve: false, value: 0, note: "Need details" },
    ),
  );
});

it("allows a different approved total within bounds", async () => {
  post.mockReset();
  renderWithIntl(
    <QueryClientProvider client={new QueryClient()}>
      <LimitRequests />
    </QueryClientProvider>,
  );
  const field = await screen.findByRole("spinbutton");
  const approve = screen.getByRole("button", { name: "Approve" });
  fireEvent.change(field, { target: { value: "100" } });
  fireEvent.click(approve);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(post).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: "125" } });
  fireEvent.click(approve);
  // The decision is read back before it is sent.
  expect(await screen.findByText("Approve this request?")).toBeVisible();
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole("button", { name: "Approve" }).at(-1)!);
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/admin/quota-requests/request/decision",
      { approve: true, value: 125, note: "" },
    ),
  );
});

it("shows every problem of the request at once and refuses a reason without words", async () => {
  post.mockReset();
  pending.value = false;
  renderWithIntl(
    <QueryClientProvider client={new QueryClient()}>
      <QuotaDialog />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button"));
  const send = await screen.findByRole("button", { name: "Send request" });
  fireEvent.click(send);
  await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
  expect(screen.getByText("Enter a reason.")).toBeVisible();

  fireEvent.change(screen.getByRole("spinbutton"), {
    target: { value: "300" },
  });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "!!!!!" } });
  fireEvent.click(send);
  expect(await screen.findByText(/Say why in words/)).toBeVisible();
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(post).not.toHaveBeenCalled();

  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Five postings this week" },
  });
  fireEvent.click(send);
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith("/quota-requests", {
      key: "daily_ai_actions_limit",
      value: 300,
      reason: "Five postings this week",
    }),
  );
  pending.value = true;
});
