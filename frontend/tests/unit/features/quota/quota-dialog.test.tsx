import { it, expect, vi } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import { QuotaDialog } from "@/features/quota/quota-dialog";
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => ({ id: "test" }),
}));
const post = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    post,
    get: async () => ({
      data: {
        data: {
          limits: { daily_ai_actions_limit: 100 },
          requests: [
            {
              id: "request",
              key: "daily_ai_actions_limit",
              status: "pending",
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
      <QuotaDialog admin />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button"));
  const reject = await screen.findByRole("button", { name: "Reject" });
  fireEvent.click(reject);
  expect(await screen.findByRole("alert")).toHaveTextContent("Enter a reason.");
  expect(post).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Need details" },
  });
  fireEvent.click(reject);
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
      <QuotaDialog admin />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button"));
  const field = await screen.findByRole("spinbutton");
  const approve = screen.getByRole("button", { name: "Approve" });
  fireEvent.change(field, { target: { value: "100" } });
  fireEvent.click(approve);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(post).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: "125" } });
  fireEvent.click(approve);
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/admin/quota-requests/request/decision",
      { approve: true, value: 125, note: "" },
    ),
  );
});
