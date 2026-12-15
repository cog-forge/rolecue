import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { VideoAnalysis } from "@/features/recruiter/applications/components/video-analysis";
import { useVideoAnalysisState } from "@/features/recruiter/applications/utils/use-video-analysis";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  user: {
    id: "11111111-1111-4111-8111-111111111111",
    full_name: "Rec",
    email: "rec@example.com",
    role: "recruiter" as const,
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

const postingId = "33333333-3333-4333-8333-333333333333";
const applicationId = "44444444-4444-4444-8444-444444444444";
const path = `/job-postings/${postingId}/applications/${applicationId}/video-analysis`;

const analysis = (over: Record<string, unknown> = {}) => ({
  status: "queued",
  attempts: 1,
  max_attempts: 3,
  summary: null,
  events: [],
  failure_reason: null,
  requested_at: "2026-12-07T04:00:00Z",
  finished_at: null,
  ...over,
});

const succeeded = () =>
  analysis({
    status: "succeeded",
    summary: "A person sits at a desk.",
    finished_at: "2026-12-07T04:02:00Z",
    events: [
      {
        type: "PHONE_USAGE",
        start_ms: 14_250,
        end_ms: 19_950,
        description: "Looks at a phone.",
        evidence: "A phone is visible.",
      },
      {
        type: "LOOKING_AWAY",
        start_ms: null,
        end_ms: null,
        description: "Looks aside.",
        evidence: "",
      },
    ],
  });

const state = (available: boolean, stored: unknown = null) => ({
  data: { success: true, data: { available, analysis: stored } },
});

function failure(status: number, code: string) {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "Error",
    data: { success: false, error: { code, message: "boom" } },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

function Harness({
  recordingReady = true,
  currentMs = 0,
  onSeek = () => {},
}: {
  recordingReady?: boolean;
  currentMs?: number;
  onSeek?: (ms: number) => void;
}) {
  const hook = useVideoAnalysisState(postingId, applicationId);
  return (
    <VideoAnalysis
      {...hook}
      recordingReady={recordingReady}
      currentMs={currentMs}
      onSeek={onSeek}
    />
  );
}

function mount(props: Parameters<typeof Harness>[0] = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  renderWithIntl(
    <QueryClientProvider client={client}>
      <Harness {...props} />
    </QueryClientProvider>,
  );
  return client;
}

async function analyzeAndConfirm() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Analyze recording" }),
  );
  const dialog = await screen.findByRole("dialog", {
    name: "Analyze this recording with AI?",
  });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Start analysis" }),
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.post.mockReset();
});

describe("VideoAnalysis", () => {
  it("reads the stored state and never starts an analysis by itself", async () => {
    mocks.get.mockResolvedValue(state(true));
    mount();
    await screen.findByRole("button", { name: "Analyze recording" });
    expect(mocks.get).toHaveBeenCalledWith(path, expect.anything());
    expect(mocks.post).not.toHaveBeenCalled();
    expect(screen.getByText(/does not see the result/i)).toBeInTheDocument();
  });

  it("shows nothing when the server has the feature off", async () => {
    mocks.get.mockResolvedValue(state(false));
    const { container } = renderOff();
    await waitFor(() => expect(mocks.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("asks for confirmation naming the paid analysis, cancels cleanly, and keeps the button mounted with aria-busy while pending", async () => {
    mocks.get.mockResolvedValue(state(true));
    let finish: (value: unknown) => void = () => {};
    mocks.post.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Analyze recording" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Analyze this recording with AI?",
    });
    expect(dialog).toHaveTextContent(/paid video-analysis usage/);
    expect(mocks.post).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(mocks.post).not.toHaveBeenCalled();

    await analyzeAndConfirm();
    const busy = await screen.findByRole("button", {
      name: "Starting analysis…",
    });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute("aria-busy", "true");

    finish({ data: { success: true, data: analysis() } });
    await screen.findByText("Waiting to start…");
  });

  it("asks once when the Recruiter confirms, then waits", async () => {
    mocks.get.mockResolvedValue(state(true));
    mocks.post.mockResolvedValue({
      data: { success: true, data: analysis() },
    });
    mount();
    await analyzeAndConfirm();
    await screen.findByText("Waiting to start…");
    expect(mocks.post).toHaveBeenCalledTimes(1);
    expect(mocks.post).toHaveBeenCalledWith(path, {});
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows progress and no button while the analysis runs", async () => {
    mocks.get.mockResolvedValue(state(true, analysis({ status: "running" })));
    mount();
    await screen.findByText("Analyzing the recording…");
    expect(screen.getByText(/about half as long/i)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers another try after a failure while attempts remain", async () => {
    mocks.get.mockResolvedValue(
      state(true, analysis({ status: "failed", failure_reason: "provider" })),
    );
    mount();
    await screen.findByText("The analysis could not be completed.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });

  it("says so, with no button, when the attempts are used up", async () => {
    mocks.get.mockResolvedValue(
      state(
        true,
        analysis({ status: "failed", failure_reason: "timeout", attempts: 3 }),
      ),
    );
    mount();
    await screen.findByText(/took too long/i);
    expect(screen.getByText(/No attempts are left/i)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("words a refused request from the error code, never the server text", async () => {
    mocks.get.mockResolvedValue(state(true));
    mocks.post.mockRejectedValue(failure(409, "VIDEO_ANALYSIS_NO_RECORDING"));
    mount();
    await analyzeAndConfirm();
    await screen.findByText(/no ready recording to analyze/i);
    expect(screen.queryByText("boom")).not.toBeInTheDocument();
  });

  it("explains a missing recording and offers no button", async () => {
    mocks.get.mockResolvedValue(state(true));
    mount({ recordingReady: false });
    await screen.findByText("The analysis needs a ready recording.");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("lists the events, jumps to one, and labels them as AI observations", async () => {
    mocks.get.mockResolvedValue(state(true, succeeded()));
    const onSeek = vi.fn();
    mount({ onSeek });
    await screen.findByText("A person sits at a desk.");
    expect(screen.getByText("2 observed events")).toBeInTheDocument();
    expect(screen.getByText(/not proof of cheating/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Phone at 0:14 – 0:19/ }),
    );
    expect(onSeek).toHaveBeenCalledExactlyOnceWith(14_250);

    // An event with no time is shown but cannot move the video.
    expect(screen.getByText("Looks aside.")).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: "Analyze recording" }),
    ).toBeNull();
  });

  it("marks the event the video is showing", async () => {
    mocks.get.mockResolvedValue(state(true, succeeded()));
    mount({ currentMs: 15_000 });
    const button = await screen.findByRole("button", { name: /Phone at/ });
    expect(button).toHaveAttribute("aria-current", "true");
  });

  it("says when nothing was observed", async () => {
    mocks.get.mockResolvedValue(
      state(true, { ...succeeded(), events: [], summary: "Nothing unusual." }),
    );
    mount();
    await screen.findByText("No unusual events were observed.");
  });
});

function renderOff() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>,
  );
}
