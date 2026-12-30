import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { RoleGate } from "@/features/auth/components/role-gate";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import {
  SessionGate,
  useSessionUser,
} from "@/features/auth/components/session-gate";
import {
  forgetSignIn,
  rememberSignIn,
} from "@/features/auth/utils/session-memory";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  replace: vi.fn(),
  getSession: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
  usePathname: () => "/dashboard",
}));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: mocks.get } }));
vi.mock("@/lib/auth/client", () => ({
  authClient: { getSession: mocks.getSession },
}));
vi.mock("goey-toast", () => ({ gooeyToast: { success: mocks.toast } }));

const user = {
  id: "9b9e9289-994d-4e62-9e65-034b9a907330",
  full_name: "Alex Doe",
  email: "alex@example.com",
  role: "candidate",
  email_verified: true,
  is_locked: false,
  onboarding_role_selected: true,
  onboarding_completed: true,
};
function Content() {
  const session = useSessionUser();
  return <p>Protected {session.role} content</p>;
}
function mount(
  role?: "candidate" | "recruiter" | "admin",
  client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } }),
) {
  renderWithIntl(
    <QueryClientProvider client={client}>
      <SessionGate>
        {role ? (
          <RoleGate role={role}>
            <Content />
          </RoleGate>
        ) : (
          <Content />
        )}
      </SessionGate>
    </QueryClientProvider>,
  );
  return client;
}
beforeEach(() => {
  forgetSignIn();
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/dashboard");
});

describe("validated workspace session", () => {
  it("keeps validated children mounted during a background session recheck", async () => {
    mocks.get.mockResolvedValueOnce({ data: { success: true, data: user } });
    const client = mount("candidate");
    const content = await screen.findByText("Protected candidate content");
    let resolve: (value: unknown) => void = () => {};
    mocks.get.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    act(() => {
      void client.refetchQueries({ queryKey: ["auth", "me"] });
    });
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Protected candidate content")).toBe(content);
    resolve({ data: { success: true, data: user } });
    await waitFor(() => expect(client.isFetching()).toBe(0));
  });
  it("does not expose content during session bootstrap", async () => {
    let resolve: (value: unknown) => void = () => {};
    mocks.get.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    mount("candidate");
    expect(screen.queryByText(/Protected/)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Checking your session",
    );
    resolve({ data: { success: true, data: user } });
    expect(
      await screen.findByText("Protected candidate content"),
    ).toBeInTheDocument();
  });
  it.each(["recruiter", "admin"] as const)(
    "redirects %s away from the candidate entry without exposing children",
    async (role) => {
      mocks.get.mockResolvedValue({
        data: { success: true, data: { ...user, role } },
      });
      mount("candidate");
      await waitFor(() =>
        expect(mocks.replace).toHaveBeenCalledWith(`/${role}/dashboard`),
      );
      expect(screen.queryByText(/Protected/)).not.toBeInTheDocument();
    },
  );
  it("allows a shared account shell to consume the actual recruiter role", async () => {
    mocks.get.mockResolvedValue({
      data: { success: true, data: { ...user, role: "recruiter" } },
    });
    mount();
    expect(
      await screen.findByText("Protected recruiter content"),
    ).toBeInTheDocument();
  });
  it("sends a guest to sign in without saying a session ended", async () => {
    window.history.replaceState(null, "", "/settings");
    const error = new AxiosError("guest");
    error.response = {
      status: 401,
      data: {},
      statusText: "Unauthorized",
      headers: {},
      config: { headers: new AxiosHeaders() },
    };
    mocks.get.mockRejectedValue(error);
    mount("candidate");
    await waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith("/login?returnTo=%2Fsettings"),
    );
    window.history.replaceState(null, "", "/");
  });
  it("sends an unauthenticated visitor on /jobs to /login?returnTo=%2Fjobs without session=ended", async () => {
    window.history.replaceState(null, "", "/jobs");
    const error = new AxiosError("guest");
    error.response = {
      status: 401,
      data: {},
      statusText: "Unauthorized",
      headers: {},
      config: { headers: new AxiosHeaders() },
    };
    mocks.get.mockRejectedValue(error);
    mount("candidate");
    await waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith("/login?returnTo=%2Fjobs"),
    );
    window.history.replaceState(null, "", "/");
  });
  it("does not display an old successful result during a failed recheck", async () => {
    rememberSignIn();
    const client = new QueryClient();
    client.setQueryData(["auth", "me"], user);
    const error = new AxiosError("expired");
    error.response = {
      status: 401,
      data: {},
      statusText: "Unauthorized",
      headers: {},
      config: { headers: new AxiosHeaders() },
    };
    mocks.get.mockRejectedValue(error);
    mount("candidate", client);
    expect(screen.queryByText(/Protected/)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith("/login?session=ended"),
    );
    expect(screen.queryByText(/Protected/)).not.toBeInTheDocument();
  });
  it("preserves a workspace deep link when the session expires", async () => {
    rememberSignIn();
    window.history.replaceState(null, "", "/applications/app-42?tab=details");
    const error = new AxiosError("expired");
    error.response = {
      status: 401,
      data: {},
      statusText: "Unauthorized",
      headers: {},
      config: { headers: new AxiosHeaders() },
    };
    mocks.get.mockRejectedValue(error);
    mount("candidate");
    await waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith(
        "/login?session=ended&returnTo=%2Fapplications%2Fapp-42%3Ftab%3Ddetails",
      ),
    );
  });
  it("fails closed for an unsupported backend role", async () => {
    mocks.get.mockResolvedValue({
      data: { success: true, data: { ...user, role: "owner" } },
    });
    mount();
    expect(
      await screen.findByRole("alert", {}, { timeout: 3000 }),
    ).toHaveTextContent("Unable to check your session");
    expect(screen.queryByText(/Protected/)).not.toBeInTheDocument();
  });
  describe("while the API cannot be reached", () => {
    const down = (status?: number) => {
      const error = new AxiosError("down");
      if (status)
        error.response = {
          status,
          data: {},
          statusText: "",
          headers: {},
          config: { headers: new AxiosHeaders() },
        };
      return error;
    };
    const wait = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("rides out a restart that takes a few seconds without an error screen", async () => {
      mocks.get
        .mockRejectedValueOnce(down())
        .mockRejectedValueOnce(down(502))
        .mockRejectedValueOnce(down(503))
        .mockResolvedValue({ data: { success: true, data: user } });
      mount("candidate");
      await wait(3_500);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await wait(4_000);
      expect(
        screen.getByText("Protected candidate content"),
      ).toBeInTheDocument();
    });

    it("says so after a longer outage, stays on that screen while it rechecks, and opens by itself", async () => {
      mocks.get.mockRejectedValue(down());
      mount("candidate");
      await wait(12_500);
      expect(screen.getByRole("alert")).toHaveTextContent(
        "This page opens by itself once the connection is back.",
      );
      const calls = mocks.get.mock.calls.length;
      await wait(5_500);
      expect(mocks.get.mock.calls.length).toBeGreaterThan(calls);
      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.queryByText(/Protected/)).not.toBeInTheDocument();
      mocks.get.mockResolvedValue({ data: { success: true, data: user } });
      await wait(6_000);
      expect(
        screen.getByText("Protected candidate content"),
      ).toBeInTheDocument();
    });

    it("never repeats a request the API refused", async () => {
      mocks.getSession.mockResolvedValue({ data: null });
      mocks.get.mockRejectedValue(down(403));
      mount("candidate");
      await wait(30_000);
      expect(mocks.get).toHaveBeenCalledTimes(1);
    });
  });
  it("cleans up the auth event before role-resolved navigation", async () => {
    window.history.replaceState(null, "", "/dashboard?auth=signed-in");
    mocks.get.mockResolvedValue({
      data: { success: true, data: { ...user, role: "admin" } },
    });
    mount("candidate");
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        "Signed in",
        expect.objectContaining({
          description: "Welcome back to your admin workspace.",
        }),
      ),
    );
    expect(window.location.search).toBe("");
  });
  it("shows recruiter-specific sign-in toast copy for recruiters", async () => {
    window.history.replaceState(
      null,
      "",
      "/recruiter/dashboard?auth=signed-in",
    );
    mocks.get.mockResolvedValue({
      data: { success: true, data: { ...user, role: "recruiter" } },
    });
    mount("recruiter");
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        "Signed in",
        expect.objectContaining({
          description: "Welcome back to your recruiter workspace.",
        }),
      ),
    );
  });
});
