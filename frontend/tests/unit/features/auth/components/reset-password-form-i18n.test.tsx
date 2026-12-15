import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ResetPasswordForm } from "@/features/auth/components/reset-password-form";

const { resetPassword } = vi.hoisted(() => ({ resetPassword: vi.fn() }));

vi.mock("@/lib/auth/client", () => ({
  authClient: { resetPassword },
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { error: vi.fn(), success: vi.fn() },
}));

describe("ResetPasswordForm translations", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the missing-link state in Vietnamese", () => {
    renderWithIntl(<ResetPasswordForm />, { locale: "vi" });
    expect(
      screen.getByRole("heading", { name: "Không có liên kết đặt lại" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Yêu cầu liên kết đặt lại mới" }),
    ).toHaveAttribute("href", "/forgot-password");
  });

  it("clears previous errors and disables fields while retrying submission", async () => {
    resetPassword.mockResolvedValueOnce({
      data: null,
      error: { message: "Expired" },
    });
    const pendingRetry = Promise.withResolvers<{ data: object; error: null }>();
    resetPassword.mockReturnValueOnce(pendingRetry.promise);

    renderWithIntl(<ResetPasswordForm token="valid-token" />);
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "Brand-New-1" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "Brand-New-1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "invalid or expired",
    );

    fireEvent.click(screen.getByRole("button", { name: "Update password" }));
    await waitFor(() =>
      expect(screen.getByLabelText("New password")).toBeDisabled(),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    pendingRetry.resolve({ data: {}, error: null });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Your password has been updated.",
    );
  });
});
