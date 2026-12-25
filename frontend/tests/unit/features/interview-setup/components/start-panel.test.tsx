import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderHook,
  fireEvent,
  screen,
  waitFor,
  within,
  act,
} from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import type { ReactNode } from "react";
import {
  StartPanel,
  type StartPlan,
} from "@/features/interview-setup/components/start-panel";
import {
  savedSetupKeys,
  type SavedSetup,
} from "@/features/interview-setup/api/saved-setup";
import type { MicrophoneReadiness } from "@/features/interview-setup/components/preflight-check";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  push: vi.fn(),
  info: vi.fn(),
  user: {
    id: "11111111-1111-4111-8111-111111111111",
    full_name: "Cam Candidate",
    email: "cam@example.com",
    role: "candidate" as const,
    email_verified: true,
    is_locked: false,
    image: null,
  },
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: mocks.get, post: mocks.post },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("goey-toast", () => ({ gooeyToast: { info: mocks.info } }));

import { useRoomEntrance } from "@/features/interview/session/room-entrance";
import { practiceView } from "../saved-setup-fixtures";

const profileId = "22222222-2222-4222-8222-222222222222";
const applicationId = "33333333-3333-4333-8333-333333333333";
const sessionId = "66666666-6666-4666-8666-666666666666";
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const practice: StartPlan = {
  kind: "new",
  request: { type: "practice", roleProfileId: profileId },
};

function session(over: Record<string, unknown> = {}) {
  return {
    id: sessionId,
    type: "practice",
    role_profile_id: profileId,
    application_id: null,
    avatar_id: null,
    voice_id: null,
    started_at: "2026-10-28T08:00:00Z",
    completed_at: null,
    evaluation_status: "pending",
    question_count: 8,
    answered_count: 0,
    ...over,
  };
}

function apiFailure(status: number, code: string, message = "server says") {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "Error",
    data: { success: false, error: { code, message } },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

function notReady(blockers: unknown, details = true) {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status: 409,
    statusText: "Conflict",
    data: {
      success: false,
      error: {
        code: "SETUP_NOT_READY",
        message: "setup is not ready",
        ...(details ? { details: { blockers } } : {}),
      },
    },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

// The bar shows the price only; the balance is read behind it, so give the wallet request a moment to land.
async function priceLoaded(options?: { timeout: number }) {
  const price = await screen.findByText("5 coins", {}, options);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  return price;
}
function wallet(balance: number) {
  mocks.get.mockImplementation((url: string) =>
    url === "/wallet"
      ? Promise.resolve({
          data: {
            success: true,
            data: { id: "w", user_id: mocks.user.id, balance },
          },
        })
      : Promise.reject(new Error(`unexpected GET ${url}`)),
  );
}

// The wallet answers "/wallet"; the Candidate's own practice price (GET /interviews/practice-price) answers
// with the price given. The public price list answers 5, so a test that sees another number reads the own one.
function walletAndPrice(balance: number, practiceCoins: number) {
  mocks.get.mockImplementation((url: string) => {
    if (url === "/wallet")
      return Promise.resolve({
        data: {
          success: true,
          data: { id: "w", user_id: mocks.user.id, balance },
        },
      });
    if (url === "/interviews/practice-price")
      return Promise.resolve({
        data: { success: true, data: { practice_coins: practiceCoins } },
      });
    if (url === "/public/pricing")
      return Promise.resolve({
        data: {
          success: true,
          data: {
            practice_coins: 5,
            interview_slot_coins: 1,
            avatar_slot_coins: 1,
            marketplace_min_coins: 1,
            marketplace_max_coins: 1_000_000,
          },
        },
      });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
}

function renderPanel(
  plan: StartPlan,
  readiness: MicrophoneReadiness = "ready",
  children?: ReactNode,
  setupReady?: boolean,
  environment?: string,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const ui = (value: MicrophoneReadiness) => (
    <QueryClientProvider client={client}>
      <StartPanel
        plan={plan}
        environment={environment}
        readiness={value}
        setupReady={setupReady}
        links={{ roleProfileId: profileId, applicationId }}
        returnPath="/interviews/new/preflight"
      >
        {children}
      </StartPanel>
    </QueryClientProvider>
  );
  const view = renderWithIntl(ui(readiness));
  return {
    ...view,
    client,
    setReadiness: (value: MicrophoneReadiness) => view.rerender(ui(value)),
  };
}

const startButton = () =>
  screen.getByRole("button", { name: /start interview|resume interview/i });

beforeEach(() => {
  mocks.get.mockReset();
  mocks.post.mockReset();
  mocks.push.mockReset();
  mocks.info.mockReset();
});

describe("a new practice interview", () => {
  it("shows the price next to the server's balance and starts only with a live microphone", async () => {
    wallet(9);
    mocks.post.mockResolvedValue({
      status: 201,
      data: { success: true, data: session() },
    });
    const view = renderPanel(practice, "not-ready");
    // The price (GET /interviews/practice-price) and the balance (GET /wallet) both load before the panel
    // shows them. The price read fails here, so the default price stands.
    expect(await priceLoaded({ timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText("5 coins")).toBeInTheDocument();
    expect(startButton()).toHaveAccessibleName("Start interview");
    expect(startButton()).toBeDisabled();
    expect(
      screen.getByText("Turn on your microphone to start."),
    ).toBeInTheDocument();

    view.setReadiness("muted");
    expect(startButton()).toBeDisabled();
    expect(
      screen.getByText("Unmute your microphone to start."),
    ).toBeInTheDocument();

    view.setReadiness("ready");
    expect(startButton()).toBeEnabled();
    fireEvent.click(startButton());
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith(`/interviews/${sessionId}/room`),
    );
    const [url, body, config] = mocks.post.mock.calls[0];
    expect(url).toBe("/interviews");
    expect(body).toEqual({ type: "practice", role_profile_id: profileId });
    expect(config.headers["Idempotency-Key"]).toMatch(uuidPattern);
    expect(mocks.info).not.toHaveBeenCalled();
  });

  it("shows the practice price an Admin set for this Candidate, not the public one", async () => {
    walletAndPrice(6, 7);
    renderPanel(practice);
    expect(await screen.findByText(/1 more coin\b/)).toBeInTheDocument();
    expect(screen.getByText("7 coins")).toBeInTheDocument();
    expect(startButton()).toHaveAccessibleName("Start interview");
    expect(startButton()).toBeDisabled();
  });

  it("starts when the balance covers the Candidate's price", async () => {
    walletAndPrice(7, 7);
    renderPanel(practice);
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(startButton()).toHaveAccessibleName("Start interview");
    expect(screen.queryByText(/more coin/)).toBeNull();
  });

  it("is free, reads no wallet and shows no price when an Admin made practice free for this Candidate", async () => {
    // U24: the public price is 5, the account's own price is 0, and 0 is what POST /interviews charges.
    walletAndPrice(0, 0);
    renderPanel(practice);
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(startButton()).toHaveAccessibleName("Start interview");
    expect(mocks.get).toHaveBeenCalledWith(
      "/interviews/practice-price",
      expect.anything(),
    );
    expect(mocks.get).not.toHaveBeenCalledWith(
      "/public/pricing",
      expect.anything(),
    );
    expect(mocks.get).not.toHaveBeenCalledWith("/wallet", expect.anything());
    expect(screen.queryByText("5 coins")).toBeNull();
    expect(screen.queryByText("Price")).toBeNull();
    // Nobody else pays for a free practice session, so the company note must not appear.
    expect(
      screen.getByText("This practice session is free."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/company covers/)).toBeNull();
  });

  it("does not offer Start when the balance is short, and opens Add coins", async () => {
    wallet(3);
    renderPanel(practice);
    expect(await screen.findByText(/2 more coins/)).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add coins" })).toBeEnabled();
  });

  it("never assumes the Candidate can pay when the balance fails to load", async () => {
    mocks.get.mockRejectedValue(new AxiosError("Network Error", "ERR_NETWORK"));
    renderPanel(practice);
    expect(
      await screen.findByText("We couldn't load your balance."),
    ).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
  });

  it("keeps the Idempotency-Key across a retry after an ambiguous failure", async () => {
    wallet(9);
    mocks.post
      .mockRejectedValueOnce(new AxiosError("timeout", "ECONNABORTED"))
      .mockResolvedValueOnce({
        status: 200,
        data: { success: true, data: session() },
      });
    renderPanel(practice);
    await priceLoaded();
    fireEvent.click(startButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You won't be charged twice.",
    );
    fireEvent.click(startButton());
    await waitFor(() => expect(mocks.push).toHaveBeenCalled());
    const keys = mocks.post.mock.calls.map(
      ([, , config]) => config.headers["Idempotency-Key"],
    );
    expect(keys[0]).toMatch(uuidPattern);
    expect(keys[1]).toBe(keys[0]);
    // The retry found the session the first attempt made: no claim about coins either way.
    expect(mocks.info).toHaveBeenCalledWith(
      "Opening your existing interview",
      expect.anything(),
    );
  });

  it("starts a new attempt after a failure that proves nothing was created", async () => {
    wallet(9);
    mocks.post
      .mockRejectedValueOnce(apiFailure(409, "QUESTION_BANK_NOT_READY"))
      .mockResolvedValueOnce({
        status: 201,
        data: { success: true, data: session() },
      });
    renderPanel(practice);
    await priceLoaded();
    fireEvent.click(startButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your interview questions are still being prepared.",
    );
    fireEvent.click(startButton());
    await waitFor(() => expect(mocks.push).toHaveBeenCalled());
    const [first, second] = mocks.post.mock.calls.map(
      ([, , config]) => config.headers["Idempotency-Key"],
    );
    expect(second).not.toBe(first);
  });

  it("offers Add coins when the server refuses for balance", async () => {
    wallet(9);
    mocks.post.mockRejectedValue(apiFailure(422, "INSUFFICIENT_BALANCE"));
    renderPanel(practice);
    await priceLoaded();
    fireEvent.click(startButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("You need 5 coins");
    expect(
      screen.getByRole("button", { name: "Add coins" }),
    ).toBeInTheDocument();
  });

  it("links a removed avatar back to the interviewer step", async () => {
    wallet(9);
    mocks.post.mockRejectedValue(
      apiFailure(400, "VALIDATION_ERROR", "avatar not found"),
    );
    renderPanel(practice);
    await priceLoaded();
    fireEvent.click(startButton());
    expect(
      await screen.findByRole("link", { name: "Change interviewer" }),
    ).toHaveAttribute(
      "href",
      `/interviews/new/interviewer?roleProfileId=${profileId}`,
    );
  });
});

describe("a resume", () => {
  const resume: StartPlan = {
    kind: "resume",
    type: "practice",
    sessionId,
    callout: <p>Unfinished interview</p>,
  };

  it("shows no price, reads no wallet and calls the side-effect-free resume", async () => {
    mocks.post.mockResolvedValue({
      status: 200,
      data: { success: true, data: session({ answered_count: 3 }) },
    });
    renderPanel(resume);
    expect(screen.getByText("Unfinished interview")).toBeInTheDocument();
    expect(screen.queryByText(/coins/)).not.toBeInTheDocument();
    expect(mocks.get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Resume interview" }));
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith(`/interviews/${sessionId}/room`),
    );
    expect(mocks.post).toHaveBeenCalledWith(`/interviews/${sessionId}/resume`);
    expect(mocks.post).toHaveBeenCalledTimes(1);
  });

  it("offers a new interview when the session finished in the meantime", async () => {
    mocks.post.mockRejectedValue(apiFailure(409, "INTERVIEW_COMPLETED"));
    renderPanel(resume);
    fireEvent.click(screen.getByRole("button", { name: "Resume interview" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This interview has already finished.",
    );
    expect(
      screen.getByRole("button", { name: "Set up a new interview" }),
    ).toBeInTheDocument();
  });
});

describe("a recruitment interview", () => {
  const recruitment: StartPlan = {
    kind: "new",
    request: { type: "recruitment", applicationId },
  };

  it("is free, reads no wallet and never names an avatar or voice", async () => {
    mocks.post.mockResolvedValue({
      status: 201,
      data: {
        success: true,
        data: session({
          type: "recruitment",
          role_profile_id: null,
          application_id: applicationId,
        }),
      },
    });
    renderPanel(recruitment);
    expect(
      screen.getByText("Free for you. The company covers this interview."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/coins/)).not.toBeInTheDocument();
    expect(startButton()).toHaveAccessibleName("Start interview");
    fireEvent.click(startButton());
    await waitFor(() => expect(mocks.push).toHaveBeenCalled());
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.post.mock.calls[0][1]).toEqual({
      type: "recruitment",
      application_id: applicationId,
    });
  });

  it("cannot start, or resume, until the camera for the recording is live", async () => {
    const client = new QueryClient();
    const panel = (cameraReady: boolean, plan: StartPlan) => (
      <QueryClientProvider client={client}>
        <StartPanel
          plan={plan}
          readiness="ready"
          cameraReady={cameraReady}
          links={{ applicationId }}
          returnPath="/interviews/new/preflight"
        />
      </QueryClientProvider>
    );
    const view = renderWithIntl(panel(false, recruitment));
    expect(startButton()).toBeDisabled();
    expect(
      screen.getByText(
        "Turn on your camera to start. This interview is recorded.",
      ),
    ).toBeInTheDocument();
    view.rerender(panel(true, recruitment));
    expect(startButton()).toBeEnabled();
    const resume: StartPlan = {
      kind: "resume",
      type: "recruitment",
      sessionId,
      callout: null,
    };
    view.rerender(panel(false, resume));
    expect(startButton()).toBeDisabled();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("cannot start until the recording consent is ticked, and says why", () => {
    const client = new QueryClient();
    const panel = (consentGiven: boolean) => (
      <QueryClientProvider client={client}>
        <StartPanel
          plan={recruitment}
          readiness="ready"
          cameraReady
          consentGiven={consentGiven}
          links={{ applicationId }}
          returnPath="/interviews/new/preflight"
        />
      </QueryClientProvider>
    );
    const view = renderWithIntl(panel(false));
    expect(startButton()).toBeDisabled();
    expect(
      screen.getByText(/Tick all three consent boxes to start/),
    ).toBeInTheDocument();
    view.rerender(panel(true));
    expect(startButton()).toBeEnabled();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("explains a full posting and leads back to the application", async () => {
    mocks.post.mockRejectedValue(apiFailure(409, "INTERVIEW_CAPACITY_FULL"));
    renderPanel(recruitment);
    fireEvent.click(startButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "All interview slots for this posting are taken.",
    );
    expect(
      screen.getByRole("link", { name: "Back to application" }),
    ).toHaveAttribute("href", `/applications/${applicationId}`);
  });
});

it("asks to continue a server-returned general session when a focused start races", async () => {
  wallet(20);
  mocks.post.mockResolvedValue({
    status: 200,
    data: {
      success: true,
      data: session({ focus_item_id: null, resumed: true }),
    },
  });
  renderPanel({
    kind: "new",
    request: {
      type: "practice",
      roleProfileId: profileId,
      focusItemId: applicationId,
    },
  });
  const control = await screen.findByRole("button", {
    name: /^Start interview/,
  });
  await waitFor(() => expect(control).toBeEnabled());
  fireEvent.click(control);
  await screen.findByRole("dialog");
  expect(screen.getByText("General practice · all topics")).toBeVisible();
  expect(mocks.push).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: "Continue existing session" }),
  );
  expect(mocks.push).toHaveBeenCalledWith(`/interviews/${sessionId}/room`);
});

describe("the saved setup's readiness", () => {
  it("keeps Start off with a hint while the setup is not ready", async () => {
    wallet(9);
    renderPanel(practice, "ready", undefined, false);
    expect(await priceLoaded()).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
    expect(screen.getByText("Finish your setup to start.")).toBeInTheDocument();
  });

  it("starts once the setup is ready", async () => {
    wallet(9);
    renderPanel(practice, "ready", undefined, true);
    expect(await priceLoaded()).toBeInTheDocument();
    expect(startButton()).toBeEnabled();
    expect(
      screen.queryByText("Finish your setup to start."),
    ).not.toBeInTheDocument();
  });
});

describe("a start the saved setup refuses (SETUP_NOT_READY)", () => {
  const key = savedSetupKeys.detail(mocks.user.id, {
    mode: "practice",
    roleProfileId: profileId,
  });

  it("explains it and puts the server's blockers into the saved setup", async () => {
    wallet(9);
    mocks.post.mockRejectedValue(
      notReady([{ code: "voice_unavailable", field: "voice" }]),
    );
    const view = renderPanel(practice);
    view.client.setQueryData(key, practiceView({ ready: true, blockers: [] }));
    expect(await priceLoaded()).toBeInTheDocument();
    fireEvent.click(startButton());
    expect(
      await screen.findByText(/setup isn't ready, so nothing was started/),
    ).toBeInTheDocument();
    expect(view.client.getQueryData<SavedSetup>(key)).toMatchObject({
      ready: false,
      blockers: [{ code: "voice_unavailable", field: "voice" }],
    });
    expect(mocks.push).not.toHaveBeenCalled();
    // The refusal proves nothing was created, so the next attempt is a new one.
    mocks.post.mockResolvedValue({
      status: 201,
      data: { success: true, data: session() },
    });
    fireEvent.click(startButton());
    await waitFor(() => expect(mocks.push).toHaveBeenCalled());
    const keys = mocks.post.mock.calls.map(
      ([, , config]) => config.headers["Idempotency-Key"],
    );
    expect(keys[0]).not.toBe(keys[1]);
  });

  it("still explains it when the answer carries no blockers", async () => {
    wallet(9);
    mocks.post.mockRejectedValue(notReady(null, false));
    const view = renderPanel(practice);
    view.client.setQueryData(key, practiceView({ ready: true, blockers: [] }));
    expect(await priceLoaded()).toBeInTheDocument();
    fireEvent.click(startButton());
    expect(
      await screen.findByText(/setup isn't ready, so nothing was started/),
    ).toBeInTheDocument();
    expect(view.client.getQueryData<SavedSetup>(key)?.blockers).toEqual([]);
  });
});

describe("the start bar", () => {
  it("keeps the price and the one action together in the bar", async () => {
    wallet(9);
    renderPanel(practice);
    const bar = screen.getByRole("region", { name: "Start your interview" });
    await priceLoaded();
    expect(within(bar).getByText("5 coins")).toBeInTheDocument();
    expect(
      within(bar).getByRole("button", { name: /Start interview/ }),
    ).toBeEnabled();
    expect(within(bar).getAllByRole("button")).toHaveLength(1);
  });

  it("is a busy button while starting and says it is opening the room on success", async () => {
    wallet(9);
    let finish!: (value: unknown) => void;
    mocks.post.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderPanel(practice);
    await priceLoaded();
    fireEvent.click(startButton());
    const busy = await screen.findByRole("button", { name: "Starting…" });
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).toBeDisabled();
    finish({ status: 201, data: { success: true, data: session() } });
    expect(
      await screen.findByRole("button", {
        name: "Opening the interview room…",
      }),
    ).toBeVisible();
  });

  it("keeps the notices out of the bar", async () => {
    wallet(2);
    renderPanel(practice);
    const bar = screen.getByRole("region", { name: "Start your interview" });
    const notice = await screen.findByText(/3 more coins/);
    expect(bar).not.toContainElement(notice);
  });
});

it.each([
  [201, "executive-3d", true],
  [200, "executive-3d", false],
  [201, "unknown", false],
] as const)(
  "arms the entrance once for %s in %s",
  async (status, room, expected) => {
    wallet(9);
    mocks.post.mockResolvedValue({
      status,
      data: { success: true, data: session() },
    });
    const { client } = renderPanel(practice, "ready", undefined, true, room);
    await waitFor(() => expect(startButton()).toBeEnabled());
    fireEvent.click(startButton());
    await waitFor(() => expect(mocks.push).toHaveBeenCalled());
    const visit = () =>
      renderHook(() => useRoomEntrance(mocks.user.id, sessionId, true, true), {
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      });
    const first = visit();
    expect(first.result.current.pending).toBe(expected);
    first.unmount();
    expect(visit().result.current.pending).toBe(false);
  },
);
