import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import type { AppLocale } from "@/lib/i18n/config";
import { AccountDetailPage } from "@/features/admin/accounts/components/account-detail-page";
import { AccountLimitsPanel } from "@/features/admin/accounts/components/account-limits-panel";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  getAccountLimits: vi.fn(),
  clearOverride: vi.fn(),
  setOverride: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  viewer: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", role: "admin" },
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: mocks.get,
    post: mocks.post,
    patch: mocks.patch,
  },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.viewer,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.toastSuccess, error: mocks.toastError },
}));
vi.mock("@/components/account/user-avatar", () => ({
  UserAvatar: () => <span />,
}));
vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", () => ({
  adminGetAccount: mocks.getAccountLimits,
  adminClearOverride: mocks.clearOverride,
  adminSetOverride: mocks.setOverride,
}));

const targetId = "22222222-2222-4222-8222-222222222222";
const sampleRecruiter = (overrides: Record<string, unknown> = {}) => ({
  id: targetId,
  name: "Sam Recruiter",
  email: "sam@example.com",
  image: null,
  role: "recruiter",
  is_locked: false,
  lock_reason: null,
  lock_expires_at: null,
  coin_balance: 250,
  question_bank_active_count: 12,
  question_bank_limit: 500,
  question_bank_custom_limit: 500,
  question_bank_default_limit: 100,
  active_job_postings_count: 2,
  max_active_job_postings_limit: 50,
  max_active_job_postings_custom: 50,
  max_active_job_postings_default: 20,
  interview_slot_price_coins: 1,
  interview_slot_price_custom: null,
  interview_slot_price_default: 1,
  practice_price_coins: 5,
  practice_price_custom: null,
  practice_price_default: 5,
  daily_ai_actions_limit: 500,
  daily_ai_actions_custom: 500,
  daily_ai_actions_default: 100,
  plan_tier: "growth",
  feature_flags: {},
  has_custom_config: true,
  created_at: "2026-10-01T12:00:00Z",
  updated_at: "2026-10-02T12:00:00Z",
  email_verified: true,
  ...overrides,
});

function mountDetail(
  initialTab:
    "overview" | "coins" | "config" | "history" | "limits" = "overview",
  locale: AppLocale = "en",
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <AccountDetailPage id={targetId} initialTab={initialTab} />
    </QueryClientProvider>,
    { locale },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({
    data: { success: true, data: sampleRecruiter() },
  });
});

describe("AccountDetailPage", () => {
  it("requires confirmation naming the target and consequence before adjusting coins", async () => {
    mocks.post.mockResolvedValue({
      data: {
        success: true,
        data: {
          user: sampleRecruiter({ coin_balance: 350 }),
          transaction_id: "99999999-9999-4999-8999-999999999999",
          delta: 100,
          replayed: false,
        },
      },
    });
    mountDetail("coins");

    fireEvent.change(await screen.findByLabelText("Amount (coins)"), {
      target: { value: "100" },
    });
    fireEvent.change(screen.getByLabelText(/Audit reason/i), {
      target: { value: "Pilot grant" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Credit 100 coins" }));

    // Must not submit before confirmation dialog is confirmed.
    expect(mocks.post).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog", {
      name: "Confirm coin credit",
    });
    expect(dialog).toHaveTextContent("Sam Recruiter");
    expect(dialog).toHaveTextContent("sam@example.com");
    expect(dialog).toHaveTextContent("250");
    expect(dialog).toHaveTextContent("350");

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Confirm credit" }),
    );
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(1));
    expect(mocks.post).toHaveBeenCalledWith(
      `/admin/users/${targetId}/wallet/adjust`,
      expect.objectContaining({
        delta: 100,
        reason: "Pilot grant",
      }),
    );
  });

  it("requires confirmation before resetting all custom defaults", async () => {
    mocks.patch.mockResolvedValue({
      data: {
        success: true,
        data: sampleRecruiter({
          has_custom_config: false,
          plan_tier: null,
          question_bank_custom_limit: null,
          max_active_job_postings_custom: null,
          daily_ai_actions_custom: null,
        }),
      },
    });
    mountDetail("config");

    const resetBtn = await screen.findByRole("button", {
      name: "Reset all defaults",
    });
    fireEvent.click(resetBtn);
    expect(mocks.patch).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog", {
      name: "Reset all overrides to system defaults?",
    });
    expect(dialog).toHaveTextContent("Sam Recruiter");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Reset all defaults" }),
    );
    await waitFor(() => expect(mocks.patch).toHaveBeenCalledTimes(1));
  });

  it("offers Lock again for a temporary lock that has expired", async () => {
    mocks.get.mockResolvedValue({
      data: {
        success: true,
        data: sampleRecruiter({
          is_locked: true,
          lock_reason: "Spam",
          lock_expires_at: "2020-01-01T00:00:00Z",
        }),
      },
    });
    mountDetail();

    fireEvent.click(
      await screen.findByRole("button", { name: "Lock account" }),
    );
    // The expired lock no longer holds, so the dialog locks again instead of offering to unlock.
    const dialog = await screen.findByRole("dialog", { name: "Lock account" });
    expect(
      within(dialog).queryByRole("heading", { name: "Unlock account" }),
    ).toBeNull();
  });

  it("renders detail navigation, KPIs, and tabs in Vietnamese", async () => {
    mountDetail("overview", "vi");

    expect(
      screen.getByRole("link", { name: "Quay lại danh sách tài khoản" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Số dư xu")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Tài khoản" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Xu" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Cấu hình" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Giới hạn" })).toBeInTheDocument();
  });
});

describe("AccountLimitsPanel", () => {
  it("shows ErrorState with retry on failure and confirms override removal", async () => {
    mocks.getAccountLimits
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue({
        effective: [
          {
            key: "qbank.max_questions",
            description: "Maximum active questions",
            value: 500,
            usage: 12,
            source: "override",
          },
        ],
        overrides: [
          {
            key: "qbank.max_questions",
            reason: "Enterprise pilot",
            expires_at: null,
          },
        ],
      });
    mocks.clearOverride.mockResolvedValue(undefined);

    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    renderWithIntl(
      <QueryClientProvider client={client}>
        <AccountLimitsPanel userId={targetId} />
      </QueryClientProvider>,
      { locale: "en" },
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load account limits");
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));

    const removeBtn = await screen.findByRole("button", {
      name: "Remove override",
    });
    fireEvent.click(removeBtn);
    expect(mocks.clearOverride).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog", {
      name: "Remove account override?",
    });
    expect(dialog).toHaveTextContent("Maximum active questions");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Remove override" }),
    );
    await waitFor(() =>
      expect(mocks.clearOverride).toHaveBeenCalledWith(
        targetId,
        "qbank.max_questions",
        "override removed",
      ),
    );
  });
});
