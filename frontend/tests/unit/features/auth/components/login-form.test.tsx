import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/features/auth/components/login-form";

const {
  replace,
  emailSignIn,
  socialSignIn,
  sendVerificationEmail,
  toastError,
  toastSuccess,
} = vi.hoisted(() => ({
  replace: vi.fn(),
  emailSignIn: vi.fn(),
  socialSignIn: vi.fn(),
  sendVerificationEmail: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("@/lib/auth/client", () => ({
  authClient: {
    signIn: { email: emailSignIn, social: socialSignIn },
    sendVerificationEmail,
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("goey-toast", () => ({
  gooeyToast: { error: toastError, success: toastSuccess },
}));
const configuredProviders = ["google", "github", "facebook"] as const;

describe("LoginForm", () => {
  it("renders sign-in controls in Vietnamese", () => {
    renderWithIntl(<LoginForm enabledProviders={["google"]} />, {
      locale: "vi",
    });
    expect(
      screen.getByRole("heading", { name: "Đăng nhập vào RoleCue" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Địa chỉ email")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Tiếp tục với Google" }),
    ).toBeInTheDocument();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    emailSignIn.mockResolvedValue({ data: {}, error: null });
    socialSignIn.mockResolvedValue({ data: {}, error: null });
    sendVerificationEmail.mockResolvedValue({ data: {}, error: null });
  });

  it("offers a new link after a broken verification link without claiming one was sent", async () => {
    renderWithIntl(<LoginForm verificationFailed />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This verification link is invalid or has expired.",
    );
    const send = screen.getByRole("button", { name: "Send a new link" });
    fireEvent.click(send);
    await waitFor(() =>
      expect(screen.getByLabelText("Email address")).toHaveAttribute(
        "aria-invalid",
        "true",
      ),
    );
    expect(sendVerificationEmail).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "new@example.com" },
    });
    fireEvent.click(send);
    expect(
      await screen.findByText(/If this address still needs verifying/),
    ).toBeVisible();
    expect(sendVerificationEmail).toHaveBeenCalledWith(
      expect.objectContaining({ email: "new@example.com" }),
    );
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("signs in with Better Auth and continues to the dashboard", async () => {
    renderWithIntl(<LoginForm enabledProviders={configuredProviders} />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "candidate@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "passphrase" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() =>
      expect(emailSignIn).toHaveBeenCalledWith({
        email: "candidate@example.com",
        password: "passphrase",
        callbackURL: "/dashboard?auth=signed-in",
      }),
    );
    expect(replace).toHaveBeenCalledWith("/dashboard?auth=signed-in");
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("shows Better Auth errors without redirecting", async () => {
    emailSignIn.mockResolvedValue({
      data: null,
      error: {
        code: "INVALID_EMAIL_OR_PASSWORD",
        message: "Invalid credentials.",
      },
    });
    renderWithIntl(<LoginForm enabledProviders={configuredProviders} />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "candidate@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "wrong-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByText("Email or password is incorrect."),
    ).toBeInTheDocument();
    expect(toastError).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("keeps a visible lock notice after credential sign-in is rejected", async () => {
    emailSignIn.mockResolvedValue({
      data: null,
      error: { code: "BANNED_USER", status: 403 },
    });
    renderWithIntl(<LoginForm enabledProviders={configuredProviders} />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "candidate@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "passphrase" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Account locked",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Contact support");
    expect(replace).not.toHaveBeenCalled();
  });

  it("explains a blocked social sign-in using Better Auth's callback code", () => {
    renderWithIntl(
      <LoginForm
        oauthFailed
        oauthError="BANNED_USER"
        enabledProviders={configuredProviders}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Account locked");
    expect(screen.getByRole("alert")).not.toHaveTextContent("Please try again");
  });

  it("does not describe an ended session as a confirmed account lock", () => {
    renderWithIntl(<LoginForm sessionEnded />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your session has ended",
    );
    expect(screen.queryByText("Account locked")).not.toBeInTheDocument();
  });

  it("continues a pending second factor without navigating to a workspace", async () => {
    emailSignIn.mockResolvedValue({
      data: { twoFactorRedirect: true, twoFactorMethods: ["totp"] },
      error: null,
    });
    renderWithIntl(<LoginForm enabledProviders={[]} />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "candidate@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "passphrase" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/two-factor"));
    expect(replace).not.toHaveBeenCalledWith("/dashboard?auth=signed-in");
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("resolves a recruiter's completed login to their role workspace", async () => {
    emailSignIn.mockResolvedValue({
      data: { user: { role: "recruiter" } },
      error: null,
    });
    renderWithIntl(<LoginForm enabledProviders={[]} />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "recruiter@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "passphrase" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(
        "/recruiter/dashboard?auth=signed-in",
      ),
    );
  });

  it("offers verification resend after an unverified email cannot sign in", async () => {
    emailSignIn.mockResolvedValue({
      data: null,
      error: { message: "Email not verified" },
    });
    renderWithIntl(<LoginForm enabledProviders={configuredProviders} />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "candidate@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "passphrase" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    fireEvent.click(
      await screen.findByRole("button", { name: "Resend verification email" }),
    );
    await waitFor(() =>
      expect(sendVerificationEmail).toHaveBeenCalledWith({
        email: "candidate@example.com",
        callbackURL: "/dashboard?auth=email-verified",
      }),
    );
  });

  it("explains how to recover when a social account is not linked", () => {
    renderWithIntl(
      <LoginForm
        enabledProviders={configuredProviders}
        oauthFailed
        oauthError="account_not_linked"
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "This social account is not linked to RoleCue. Sign in with your original method first.",
    );
  });

  it.each([
    ["Google", "google"],
    ["GitHub", "github"],
    ["Facebook", "facebook"],
  ])("starts %s OAuth through Better Auth", async (name, provider) => {
    renderWithIntl(<LoginForm enabledProviders={configuredProviders} />);
    fireEvent.click(
      screen.getByRole("button", { name: `Continue with ${name}` }),
    );
    await waitFor(() =>
      expect(socialSignIn).toHaveBeenCalledWith({
        provider,
        callbackURL: "/dashboard?auth=signed-in",
        errorCallbackURL: "/login?oauth=failed",
      }),
    );
  });

  it("hides social sign-in options and email divider when provider credentials are missing", () => {
    renderWithIntl(<LoginForm enabledProviders={[]} />);
    expect(
      screen.queryByRole("button", { name: "Continue with Google" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Continue with GitHub" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Continue with Facebook" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("or continue with email"),
    ).not.toBeInTheDocument();
  });

  it("matches visible Connecting label in accessible name while OAuth is pending", async () => {
    socialSignIn.mockReturnValueOnce(new Promise(() => {}));
    renderWithIntl(<LoginForm enabledProviders={["google"]} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );
    const pendingButton = await screen.findByRole("button", {
      name: "Connecting…",
    });
    expect(pendingButton).toBeDisabled();
    expect(pendingButton).toHaveAttribute("aria-busy", "true");
  });

  it("disables verification resend while sending to prevent double-submit", async () => {
    const pendingResend = Promise.withResolvers<{
      data: object;
      error: null;
    }>();
    emailSignIn.mockResolvedValue({
      data: null,
      error: { message: "Email not verified" },
    });
    sendVerificationEmail.mockReturnValueOnce(pendingResend.promise);
    renderWithIntl(<LoginForm enabledProviders={[]} />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "candidate@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "passphrase" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    const resendButton = await screen.findByRole("button", {
      name: "Resend verification email",
    });
    fireEvent.click(resendButton);
    const sendingButton = await screen.findByRole("button", {
      name: "Sending…",
    });
    expect(sendingButton).toBeDisabled();
    expect(sendingButton).toHaveAttribute("aria-busy", "true");
    fireEvent.click(sendingButton);
    expect(sendVerificationEmail).toHaveBeenCalledOnce();
    pendingResend.resolve({ data: {}, error: null });
    expect(
      await screen.findByRole("button", { name: "Resend verification email" }),
    ).toBeEnabled();
  });
  it("preserves the allowlisted security return destination after an OAuth failure", async () => {
    renderWithIntl(
      <LoginForm returnTo="/settings" enabledProviders={["google"]} />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );
    await waitFor(() =>
      expect(socialSignIn).toHaveBeenCalledWith({
        provider: "google",
        callbackURL: "/settings?auth=signed-in",
        errorCallbackURL: "/login?oauth=failed&returnTo=%2Fsettings",
      }),
    );
  });
});
