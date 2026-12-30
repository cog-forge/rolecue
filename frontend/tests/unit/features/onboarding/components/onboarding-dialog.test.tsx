import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import type { SessionUser } from "@/features/auth/schemas/session-schema";
import { OnboardingDialog } from "@/features/onboarding/components/onboarding-dialog";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  replace: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: { get: mocks.get, post: mocks.post },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));
vi.mock("@/features/auth/hooks/use-sign-out", () => ({
  useSignOut: () => ({
    signOut: mocks.signOut,
    pending: false,
    error: false,
  }),
}));

const baseUser: SessionUser = {
  id: "11111111-1111-4111-8111-111111111111",
  full_name: "New user",
  email: "alex@example.com",
  role: "candidate",
  email_verified: true,
  is_locked: false,
  image: null,
  onboarding_role_selected: false,
  onboarding_completed: false,
};

function renderDialog(
  user: SessionUser = baseUser,
  locale: "en" | "vi" = "en",
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <OnboardingDialog user={user} />
    </QueryClientProvider>,
    { locale },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("OnboardingDialog", () => {
  it("shows a structured loading skeleton while fetching profile details", () => {
    mocks.get.mockReturnValue(new Promise(() => {}));
    renderDialog({ ...baseUser, onboarding_role_selected: true });
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("Loading your profile…");
    expect(
      status.querySelectorAll("[data-slot=skeleton]").length,
    ).toBeGreaterThan(0);
  });

  it("shows a recoverable error state with retry when profile load fails", async () => {
    mocks.get.mockRejectedValueOnce(new Error("offline"));
    renderDialog({ ...baseUser, onboarding_role_selected: true });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Unable to load your profile.",
    );
    const retry = screen.getByRole("button", { name: "Try again" });
    mocks.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          ...baseUser,
          company_name: null,
          company_website: null,
          created_at: "2026-10-08T00:00:00Z",
          updated_at: "2026-10-08T00:00:00Z",
        },
      },
    });
    fireEvent.click(retry);
    expect(await screen.findByLabelText("Display name")).toBeInTheDocument();
  });

  it("uses localized Vietnamese fallback copy when saving the selected role fails", async () => {
    mocks.post.mockRejectedValueOnce(new Error("network"));
    renderDialog(baseUser, "vi");
    fireEvent.click(screen.getByRole("radio", { name: /^ứng viên/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /Tiếp tục với vai trò ứng viên/i }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Xác nhận vai trò ứng viên/i }),
    );
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Không thể lưu thông tin của bạn. Vui lòng thử lại.",
      );
    });
  });
});
