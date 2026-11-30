import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RegisterForm } from "@/features/auth/components/register-form";

const { signUpEmail } = vi.hoisted(() => ({ signUpEmail: vi.fn() }));

vi.mock("@/lib/auth/client", () => ({
  authClient: {
    signUp: { email: signUpEmail },
    sendVerificationEmail: vi.fn(),
  },
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { error: vi.fn(), success: vi.fn() },
}));

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe("RegisterForm validation while typing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows nothing before a field is touched", () => {
    renderWithIntl(<RegisterForm />);
    type("Password", "abc");
    // The always-visible hint is not an error; only an alert is.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the password error when the field is left, then follows typing", async () => {
    renderWithIntl(<RegisterForm />);
    type("Password", "abc");
    fireEvent.blur(screen.getByLabelText("Password"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Use at least 8 characters",
    );
    type("Password", "abcdefgh");
    await waitFor(() =>
      expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
    );
    expect(signUpEmail).not.toHaveBeenCalled();
  });

  it("re-checks the confirmation when the password changes afterwards", async () => {
    renderWithIntl(<RegisterForm />);
    type("Password", "abcdefgh");
    type("Confirm password", "abcdefgh");
    fireEvent.blur(screen.getByLabelText("Confirm password"));
    await waitFor(() =>
      expect(
        screen.queryByText("Passwords do not match"),
      ).not.toBeInTheDocument(),
    );
    type("Password", "abcdefgh1");
    expect(await screen.findByText("Passwords do not match")).toBeVisible();
    type("Password", "abcdefgh");
    await waitFor(() =>
      expect(
        screen.queryByText("Passwords do not match"),
      ).not.toBeInTheDocument(),
    );
  });
});
