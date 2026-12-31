import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import {
  AccountAuditHistoryPanel,
  AccountCoinsPanel,
  AccountConfigPanel,
} from "@/features/admin/accounts/components/account-detail-panels";
import type { AdminAccount } from "@/features/admin/accounts/api/accounts";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: mocks.get,
    post: mocks.post,
    patch: mocks.patch,
  },
}));

vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

const sampleUser: AdminAccount = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Sam Recruiter",
  email: "sam@example.com",
  image: null,
  role: "recruiter",
  banned: false,
  banReason: null,
  banExpires: null,
  emailVerified: true,
  coinBalance: 100,
  questionBankActiveCount: 5,
  questionBankLimit: 100,
  questionBankCustomLimit: null,
  questionBankDefaultLimit: 100,
  activeJobPostingsCount: 1,
  maxActiveJobPostingsLimit: 20,
  maxActiveJobPostingsCustom: null,
  maxActiveJobPostingsDefault: 20,
  interviewSlotPriceCoins: 1,
  interviewSlotPriceCustom: null,
  interviewSlotPriceDefault: 1,
  practicePriceCoins: 5,
  practicePriceCustom: null,
  practicePriceDefault: 5,
  dailyAiActionsLimit: 100,
  dailyAiActionsCustom: null,
  dailyAiActionsDefault: 100,
  planTier: null,
  featureFlags: {},
  hasCustomConfig: false,
  createdAt: new Date("2026-10-01T12:00:00Z"),
  updatedAt: new Date("2026-10-02T12:00:00Z"),
};

function wrap(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  );
}

describe("AccountAuditHistoryPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders distinct badges for lock, unlock, entitlement and config audit actions", async () => {
    mocks.get.mockResolvedValue({
      data: {
        success: true,
        data: {
          logs: [
            {
              id: "11111111-1111-4111-8111-111111111111",
              actor_admin_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              actor_admin_name: "Admin One",
              target_user_id: sampleUser.id,
              action: "account_lock",
              delta_amount: null,
              before_state: { is_locked: false },
              after_state: { is_locked: true },
              reason: "Policy breach",
              transaction_id: null,
              created_at: "2026-12-10T10:00:00Z",
            },
            {
              id: "22222222-2222-4222-8222-222222222221",
              actor_admin_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              actor_admin_name: "Admin One",
              target_user_id: sampleUser.id,
              action: "account_unlock",
              delta_amount: null,
              before_state: { is_locked: true },
              after_state: { is_locked: false },
              reason: "account_unlock",
              transaction_id: null,
              created_at: "2026-12-11T10:00:00Z",
            },
            {
              id: "33333333-3333-4333-8333-333333333331",
              actor_admin_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              actor_admin_name: "Admin One",
              target_user_id: sampleUser.id,
              action: "entitlement_override",
              delta_amount: null,
              before_state: {},
              after_state: { limit: 300 },
              reason: "Enterprise upgrade",
              transaction_id: null,
              created_at: "2026-12-12T10:00:00Z",
            },
            {
              id: "44444444-4444-4444-8444-444444444441",
              actor_admin_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              actor_admin_name: "Admin One",
              target_user_id: sampleUser.id,
              action: "user_config_update",
              delta_amount: null,
              before_state: { plan_tier: null },
              after_state: { plan_tier: "growth" },
              reason: "Plan switch",
              transaction_id: null,
              created_at: "2026-12-13T10:00:00Z",
            },
          ],
        },
      },
    });

    wrap(
      <AccountAuditHistoryPanel
        viewerId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
        userId={sampleUser.id}
      />,
    );

    expect(await screen.findByText("Account locked")).toBeTruthy();
    expect(screen.getByText("Account unlocked")).toBeTruthy();
    expect(screen.getByText("Entitlement update")).toBeTruthy();
    expect(screen.getByText("Config update")).toBeTruthy();
  });
});

describe("AccountCoinsPanel idempotency key lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rotates idempotency_key after a confirmed 4xx error and preserves it across 5xx retries of the same delta", async () => {
    const axios400 = new AxiosError(
      "Bad Request",
      "ERR_BAD_REQUEST",
      undefined,
      undefined,
      {
        status: 400,
        statusText: "Bad Request",
        headers: {},
        config: { headers: new AxiosHeaders() },
        data: { error: { code: "VALIDATION_ERROR", message: "bad" } },
      },
    );
    const axios500 = new AxiosError(
      "Server Error",
      "ERR_BAD_RESPONSE",
      undefined,
      undefined,
      {
        status: 500,
        statusText: "Internal Server Error",
        headers: {},
        config: { headers: new AxiosHeaders() },
        data: { error: { code: "INTERNAL_ERROR", message: "boom" } },
      },
    );

    mocks.post
      .mockRejectedValueOnce(axios400)
      .mockRejectedValueOnce(axios500)
      .mockRejectedValueOnce(axios500);

    wrap(
      <AccountCoinsPanel
        user={sampleUser}
        onUpdated={vi.fn()}
        errorsT={
          ((k: string) => k) as unknown as ComponentProps<
            typeof AccountCoinsPanel
          >["errorsT"]
        }
      />,
    );

    fireEvent.change(screen.getByLabelText("Amount (coins)"), {
      target: { value: "50" },
    });
    fireEvent.change(screen.getByLabelText(/Audit reason/), {
      target: { value: "Bonus grant" },
    });

    const openConfirmAndSubmit = async () => {
      fireEvent.click(screen.getByRole("button", { name: "Credit 50 coins" }));
      const confirmBtn = await screen.findByRole("button", {
        name: "Confirm credit",
      });
      fireEvent.click(confirmBtn);
    };

    // Attempt 1 -> 400 clears the attempt key so attempt 2 sends a new key.
    await openConfirmAndSubmit();
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(1));
    const key1 = mocks.post.mock.calls[0][1].idempotency_key as string;

    // Attempt 2 -> 500 keeps the attempt key so attempt 3 (same delta) reuses it.
    fireEvent.click(screen.getByRole("button", { name: "Confirm credit" }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(2));
    const key2 = mocks.post.mock.calls[1][1].idempotency_key as string;
    expect(key2).not.toBe(key1);

    // Attempt 3 -> same delta after 500 reuses key2.
    fireEvent.click(screen.getByRole("button", { name: "Confirm credit" }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(3));
    const key3 = mocks.post.mock.calls[2][1].idempotency_key as string;
    expect(key3).toBe(key2);
  });
});

describe("AccountCoinsPanel amount", () => {
  it("refuses a decimal instead of cutting it to a whole number, and names one coin", () => {
    wrap(
      <AccountCoinsPanel
        user={sampleUser}
        onUpdated={vi.fn()}
        errorsT={
          ((k: string) => k) as unknown as ComponentProps<
            typeof AccountCoinsPanel
          >["errorsT"]
        }
      />,
    );
    const amount = screen.getByLabelText("Amount (coins)");
    fireEvent.change(screen.getByLabelText(/Audit reason/), {
      target: { value: "Bonus grant" },
    });

    fireEvent.change(amount, { target: { value: "1.5" } });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter a whole number from 1 to 1,000,000.",
    );
    expect(amount).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("button", { name: /^Credit \d/ })).toBeNull();

    fireEvent.change(amount, { target: { value: "1" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Credit 1 coin" })).toBeEnabled();
  });
});

describe("AccountConfigPanel and the custom posting limit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.patch.mockRejectedValue(new Error("only the request matters"));
  });

  // The limit has no input here: an approved quota request sets it.
  const renderConfig = () =>
    wrap(
      <AccountConfigPanel
        user={{
          ...sampleUser,
          maxActiveJobPostingsLimit: 45,
          maxActiveJobPostingsCustom: 45,
          hasCustomConfig: true,
        }}
        onUpdated={vi.fn()}
        errorsT={
          ((k: string) => k) as unknown as ComponentProps<
            typeof AccountConfigPanel
          >["errorsT"]
        }
      />,
    );

  it("keeps it when another setting is saved", async () => {
    renderConfig();
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
    await waitFor(() => expect(mocks.patch).toHaveBeenCalledTimes(1));
    expect(mocks.patch.mock.calls[0][1]).toMatchObject({
      max_active_job_postings: 45,
      plan_tier: null,
    });
  });

  it("clears it with every other override on reset", async () => {
    renderConfig();
    fireEvent.click(screen.getByRole("button", { name: "Reset all defaults" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Reset all defaults" }),
    );
    await waitFor(() => expect(mocks.patch).toHaveBeenCalledTimes(1));
    expect(mocks.patch.mock.calls[0][1]).toMatchObject({
      max_active_job_postings: null,
    });
  });
});
