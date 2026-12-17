import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccountDataSettings,
  DeleteAccountSettings,
} from "@/features/account-security/components/account-data-settings";

const needs = {
  has_password: false,
  has_totp: false,
  recent_sign_in: true,
  wallet_balance: 0,
  pending_payment: false,
};

const {
  fetchErasureRequirements,
  fetchMyDataExport,
  deleteMyAccount,
  signOut,
  endLocalSession,
  user,
} = vi.hoisted(() => ({
  fetchErasureRequirements: vi.fn(),
  fetchMyDataExport: vi.fn(),
  deleteMyAccount: vi.fn(),
  signOut: vi.fn(),
  endLocalSession: vi.fn(),
  user: { role: "candidate", email: "alex@example.test" },
}));

vi.mock("@/features/account-security/api/account", () => ({
  EXPORT_LINK_MINUTES: 15,
  ERASURE_CONFIRMATION: "DELETE",
  fetchErasureRequirements,
  fetchMyDataExport,
  deleteMyAccount,
}));
vi.mock("@/lib/auth/client", () => ({ authClient: { signOut } }));
vi.mock("@/features/auth/hooks/use-sign-out", () => ({
  useEndLocalSession: () => endLocalSession,
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => user,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: vi.fn(), error: vi.fn() },
}));

describe("DeleteAccountSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    user.role = "candidate";
    fetchErasureRequirements.mockResolvedValue(needs);
  });

  function openDialog() {
    renderWithIntl(
      <QueryClientProvider client={new QueryClient()}>
        <DeleteAccountSettings />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
  }

  async function typeConfirmation() {
    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), {
      target: { value: "DELETE" },
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Delete my account" }),
      ).toBeEnabled(),
    );
  }

  it("asks for the password and the forfeit before it can delete", async () => {
    fetchErasureRequirements.mockResolvedValue({
      ...needs,
      has_password: true,
      wallet_balance: 3,
    });
    deleteMyAccount.mockResolvedValueOnce(undefined);
    openDialog();
    const confirm = screen.getByRole("button", { name: "Delete my account" });
    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), {
      target: { value: "DELETE" },
    });
    fireEvent.change(await screen.findByLabelText("Current password"), {
      target: { value: "secret" },
    });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(deleteMyAccount).toHaveBeenCalledWith({
        password: "secret",
        forfeit_balance: true,
      }),
    );
  });

  it("keeps the delete button disabled until the confirmation word is typed", async () => {
    openDialog();
    const confirm = screen.getByRole("button", { name: "Delete my account" });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), {
      target: { value: "delete" },
    });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), {
      target: { value: "DELETE" },
    });
    await waitFor(() => expect(confirm).toBeEnabled());
  });

  it("warns that the wallet is lost, and tells a recruiter about the open-work block", () => {
    openDialog();
    expect(screen.getByText(/coins left in your wallet/i)).toBeInTheDocument();
    expect(
      screen.queryByText(/cannot delete an account that has open/i),
    ).toBeNull();
  });

  it("tells a recruiter up front that open postings block deletion", () => {
    user.role = "recruiter";
    openDialog();
    expect(
      screen.getByText(/cannot delete an account that has open/i),
    ).toBeInTheDocument();
  });

  it("deletes, then ends the session", async () => {
    deleteMyAccount.mockResolvedValueOnce(undefined);
    signOut.mockResolvedValueOnce({ error: null });
    openDialog();
    await typeConfirmation();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(endLocalSession).toHaveBeenCalledTimes(1));
    expect(deleteMyAccount).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("stays signed in and shows the reason when the API refuses", async () => {
    deleteMyAccount.mockRejectedValueOnce(
      Object.assign(new Error("conflict"), {
        isAxiosError: true,
        response: {
          status: 409,
          data: {
            success: false,
            error: { code: "ACCOUNT_HAS_ACTIVE_WORK", message: "busy" },
          },
        },
      }),
    );
    openDialog();
    await typeConfirmation();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You cannot delete your account",
    );
    expect(
      screen.getByLabelText("Type DELETE to confirm"),
    ).toHaveAccessibleDescription(/You cannot delete your account/);
    expect(screen.getByText("alex@example.test")).toBeInTheDocument();
    expect(endLocalSession).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("is not offered to an administrator", () => {
    user.role = "admin";
    renderWithIntl(<DeleteAccountSettings />);
    expect(screen.queryByRole("button", { name: "Delete account" })).toBeNull();
  });
});

describe("AccountDataSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    user.role = "candidate";
  });

  it("fetches the export when asked and states the link lifetime", async () => {
    fetchMyDataExport.mockResolvedValueOnce({ link_ttl_seconds: 900 });
    Object.assign(URL, {
      createObjectURL: vi.fn(() => "blob:test"),
      revokeObjectURL: vi.fn(),
    });
    renderWithIntl(<AccountDataSettings />);
    expect(screen.getByText(/expire after 15 minutes/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download my data" }));
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalled(), {
      timeout: 3000,
    });
    expect(fetchMyDataExport).toHaveBeenCalledTimes(1);
  });
});
