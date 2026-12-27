import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { AvatarPerformance } from "@/components/avatar-viewer/avatar-director";
import { markRoomStart } from "@/features/interview/session/room-entrance";
import { InterviewRoom } from "@/features/interview/components/interview-room";
import type { AppLocale } from "@/lib/i18n/config";
import { IntlWrapper } from "@tests/helpers/intl";
import { installMediaFakes } from "../audio/media-fakes";
import { installRecordingFakes } from "../recording/recording-fakes";
import { FakeRecognition } from "../answer/fake-recognition";
import {
  FakeSocket,
  serverMessage,
  syncData,
  textTurn,
} from "../transport/fake-socket";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  viewer: vi.fn(),
  replace: vi.fn(),
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: mocks.get, post: mocks.post },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, push: vi.fn() }),
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => ({ id: "candidate-1" }),
}));
vi.mock("@/components/avatar-viewer/avatar-viewer", () => ({
  AvatarViewer: (props: { fallbackReason?: string }) => {
    mocks.viewer(props);
    return <p>{props.fallbackReason}</p>;
  },
}));
const id = "aaaaaaaa-aaaa-4aaa-8aaa-000000000053";
const details = {
  id,
  type: "practice",
  avatar_id: null,
  current_question: { position: 1, content: "Legacy text question" },
  turns: [{ position: 1, question: "Old question", answer: "Old answer" }],
  answered_count: 1,
  question_count: 8,
  completed_at: null,
};
const ok = (data: unknown) => ({ data: { success: true, data } });
function mount(locale: AppLocale = "en", fresh = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (fresh) {
    markRoomStart(client, "candidate-1", id, true);
    mocks.get.mockResolvedValue(
      ok({ ...details, role_profile_id: id, avatar_id: id }),
    );
  }
  return render(
    <QueryClientProvider client={client}>
      <IntlWrapper locale={locale}>
        <InterviewRoom interviewId={id} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
}
/** Opens the menu for a hard question, and picks one of its actions. */
function ask(action: string) {
  openHelp();
  fireEvent.click(screen.getByRole("menuitem", { name: action }));
}
function openHelp() {
  fireEvent.keyDown(
    screen.getByRole("button", { name: "Help with this question" }),
    { key: "Enter" },
  );
}
/** Typing is behind "More". */
function typeInstead() {
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  fireEvent.click(screen.getByRole("button", { name: "Type instead" }));
}
let seq = 0;
function serve(
  socket: FakeSocket,
  type: string,
  data: unknown,
  replyTo?: string,
) {
  act(() => socket.receive(serverMessage(type, data, ++seq, { replyTo })));
}
function sent(socket: FakeSocket, type: string) {
  return socket.sentMessages().filter((message) => message.type === type);
}
async function connected() {
  await waitFor(() => expect(FakeSocket.instances).toHaveLength(1));
  const socket = FakeSocket.latest();
  act(() => socket.open());
  return socket;
}
/** Opens a socket and brings the room to `listening` on a text-only first question. */
async function listening(
  socket: FakeSocket,
  sync: Parameters<typeof syncData>[0] = {},
) {
  serve(socket, "session.sync", syncData(sync));
  serve(socket, "interviewer.turn", textTurn(1));
  serve(socket, "state", { state: "listening", position: 1 });
  await screen.findByText("Your turn to answer");
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:8080");
  seq = 0;
  FakeSocket.reset();
  vi.stubGlobal("WebSocket", FakeSocket);
  mocks.get.mockResolvedValue(ok(details));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("connects the live socket and never uses the REST turn flow or the preview", async () => {
  mount();
  expect(await screen.findByText("Practice room")).toBeVisible();
  const socket = await connected();
  expect(socket.url).toBe(`ws://localhost:8080/interviews/${id}/live`);
  expect(socket.protocols).toEqual(["rolecue.interview.v1"]);
  expect(screen.queryByText("Preview")).not.toBeInTheDocument();
  expect(screen.queryByText("Legacy text question")).not.toBeInTheDocument();
  expect(screen.queryByText("Old answer")).not.toBeInTheDocument();
  expect(screen.getByText("Connecting to your interviewer…")).toBeVisible();
  expect(
    mocks.get.mock.calls.every(([path]) => path === `/interviews/${id}`),
  ).toBe(true);
  expect(mocks.post).not.toHaveBeenCalled();
});
it("shows the transcript panel with real captions only", async () => {
  mount();
  await screen.findByText("Practice room");
  expect(
    screen.queryByRole("region", { name: "Live transcript" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  fireEvent.click(screen.getByRole("switch", { name: "Conversation" }));
  expect(screen.getByRole("region", { name: "Live transcript" })).toBeVisible();
  expect(
    screen.getByText(
      "Questions and your answers appear here as the interview goes on.",
    ),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Close conversation" }));
  expect(
    screen.queryByRole("region", { name: "Live transcript" }),
  ).not.toBeInTheDocument();
  expect(mocks.post).not.toHaveBeenCalled();
});
it("only acquires audio on demand, toggles the real track, and releases it on unmount", async () => {
  const { media, tracks } = installMediaFakes();
  const view = mount();
  await screen.findByText("Practice room");
  expect(media.getUserMedia).not.toHaveBeenCalled();
  const renders = mocks.viewer.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "Enable microphone" }));
  await screen.findByRole("button", { name: "Mute microphone" });
  expect(media.getUserMedia).toHaveBeenCalledExactlyOnceWith({
    audio: true,
    video: false,
  });
  expect(tracks[0].enabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Mute microphone" }));
  expect(tracks[0].enabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Unmute microphone" }));
  expect(tracks[0].enabled).toBe(true);
  expect(mocks.viewer).toHaveBeenCalledTimes(renders);
  view.unmount();
  expect(tracks[0].stop).toHaveBeenCalledTimes(1);
  expect(mocks.post).not.toHaveBeenCalled();
});
it("shows permission refusal, supports retry, and can stop microphone capture", async () => {
  const { media, tracks } = installMediaFakes();
  media.getUserMedia.mockRejectedValueOnce(
    new DOMException("Denied", "NotAllowedError"),
  );
  mount();
  await screen.findByText("Practice room");
  fireEvent.click(screen.getByRole("button", { name: "Enable microphone" }));
  expect(
    await screen.findByText(/Microphone access is not allowed/),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Retry microphone" }));
  await screen.findByRole("button", { name: "Mute microphone" });
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  fireEvent.click(screen.getByRole("button", { name: "Stop microphone" }));
  expect(tracks[0].stop).toHaveBeenCalledTimes(1);
  expect(
    screen.getByRole("button", { name: "Enable microphone" }),
  ).toBeVisible();
});
it("keeps recruitment avatar private and leaves preview controls usable when details fail", async () => {
  mocks.get.mockResolvedValue(
    ok({
      ...details,
      type: "recruitment",
      avatar_id: "bbbbbbbb-bbbb-4bbb-8bbb-000000000001",
    }),
  );
  mount();
  expect(await screen.findByText("Recruitment room")).toBeVisible();
  expect(
    mocks.get.mock.calls.every(([path]) => !path.includes("/inventory")),
  ).toBe(true);
  expect(mocks.post).not.toHaveBeenCalled();
});
it("refetches metadata only when Retry interviewer is requested", async () => {
  mocks.get.mockRejectedValueOnce(new Error("Offline"));
  mount();
  expect(
    await screen.findByText(/Unable to load interview details/),
  ).toBeVisible();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry interviewer" }));
  });
  await waitFor(() => expect(screen.getByText("Practice room")).toBeVisible());
  expect(mocks.post).not.toHaveBeenCalled();
});
it("shows the question over the bar and sends a typed answer", async () => {
  mount();
  const socket = await connected();
  serve(socket, "session.sync", syncData());
  serve(socket, "interviewer.turn", textTurn(1, { text: "Why Go?" }));
  const log = document.getElementById("room-transcript")!;
  expect(within(log).getByText("Why Go?")).toBeInTheDocument();
  expect(
    screen.getAllByText("Why Go?").filter((node) => !log.contains(node)),
  ).toHaveLength(1);
  expect(screen.getByText("Question 1 of 3")).toBeVisible();
  expect(sent(socket, "turn.played")).toEqual([
    expect.objectContaining({ data: { position: 1 } }),
  ]);
  serve(socket, "state", { state: "listening", position: 1 });
  const room = screen.getByRole("region", { name: "Interview room" });
  expect(room).toHaveAttribute("data-performance-state", "listening");
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  typeInstead();
  const send = screen.getByRole("button", { name: "Send answer" });
  expect(send).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Your answer"), {
    target: { value: "  Simple and fast.  " },
  });
  fireEvent.click(send);
  const [answer] = sent(socket, "answer.text");
  expect(answer).toMatchObject({
    v: 1,
    data: { position: 1, text: "Simple and fast." },
  });
  expect(screen.getByText("Sending your answer…")).toBeVisible();
  serve(socket, "state", { state: "processing", position: 1 });
  expect(room).toHaveAttribute("data-performance-state", "processing");
  serve(
    socket,
    "answer.accepted",
    {
      position: 1,
      answered_count: 1,
      duplicate: false,
      transcript: "Simple and fast.",
    },
    String(answer.id),
  );
  expect(screen.getByText("Simple and fast.")).toBeVisible();
  serve(socket, "state", { state: "transitioning", position: null });
  expect(screen.getByText("Preparing the next question…")).toBeVisible();
  expect(mocks.post).not.toHaveBeenCalled();
});
const stillUnanswered =
  "Reconnected. This question is still unanswered. Record or type your answer.";
const canContinue = "Reconnected. You can continue your answer.";
function type(text: string) {
  fireEvent.change(screen.getByLabelText("Your answer"), {
    target: { value: text },
  });
}

it("does not tell the Candidate to continue an answer that was lost with the page", async () => {
  mount();
  const socket = await connected();
  await listening(socket, { restored_question: true });
  typeInstead();
  type("Only the second half.");
  expect(screen.getByText(stillUnanswered)).toBeVisible();
  expect(screen.queryByText(canContinue)).not.toBeInTheDocument();
});
it("says to continue only when what was typed survived the dropped socket", async () => {
  mount();
  const first = await connected();
  await listening(first);
  typeInstead();
  type("The first half");
  act(() => first.drop(1011));
  await waitFor(() => expect(FakeSocket.instances).toHaveLength(2));
  const second = FakeSocket.latest();
  act(() => second.open());
  serve(second, "session.sync", syncData({ resumed: true }));
  serve(second, "interviewer.turn", textTurn(1));
  serve(second, "state", { state: "listening", position: 1 });
  expect(screen.getByText(canContinue)).toBeVisible();
});

it("shows localized retry copy for a failed spoken answer", async () => {
  mount();
  const socket = await connected();
  await listening(socket);
  typeInstead();
  fireEvent.change(screen.getByLabelText("Your answer"), {
    target: { value: "Hello" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
  const [answer] = sent(socket, "answer.text");
  serve(
    socket,
    "error",
    {
      code: "STT_NO_SPEECH",
      message: "internal detail",
      retryable: true,
      fatal: false,
    },
    String(answer.id),
  );
  serve(socket, "state", { state: "listening", position: 1 });
  expect(
    screen.getByText("We didn't catch any speech. Please answer again."),
  ).toBeVisible();
  expect(screen.queryByText("internal detail")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Send answer" })).toBeDisabled();
});
it("reconnects after a dropped socket without replaying a played turn", async () => {
  mount();
  const first = await connected();
  await listening(first);
  act(() => first.drop(1011));
  expect(screen.getByText("Connection lost. Reconnecting…")).toBeVisible();
  const room = screen.getByRole("region", { name: "Interview room" });
  expect(room).toHaveAttribute("data-performance-state", "idle");
  await waitFor(() => expect(FakeSocket.instances).toHaveLength(2));
  const second = FakeSocket.latest();
  act(() => second.open());
  serve(second, "session.sync", syncData({ resumed: true }));
  serve(second, "interviewer.turn", textTurn(1));
  const [played] = sent(first, "turn.played");
  const [again] = sent(second, "turn.played");
  expect(again).toMatchObject({ data: { position: 1 } });
  expect(again.id).not.toBe(played.id);
  serve(second, "state", { state: "listening", position: 1 });
  expect(
    screen.queryByText("Connection lost. Reconnecting…"),
  ).not.toBeInTheDocument();
  // Once over the bar and once in the conversation.
  expect(screen.getAllByText("Question 1?")).toHaveLength(2);
});
it("stops for a superseded socket and reconnects only on request", async () => {
  mount();
  const socket = await connected();
  await listening(socket);
  act(() => socket.drop(4001));
  expect(
    screen.getByText("This interview continues in another window"),
  ).toBeVisible();
  expect(screen.queryByText("Your turn to answer")).not.toBeInTheDocument();
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(FakeSocket.instances).toHaveLength(1);
  expect(mocks.get).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Continue here" }));
  await waitFor(() => expect(FakeSocket.instances).toHaveLength(2));
});
it("shows a stop banner, not a retry, when the session no longer accepts answers", async () => {
  mount();
  const socket = await connected();
  await listening(socket);
  serve(socket, "error", {
    code: "APPLICATION_NOT_ELIGIBLE",
    message: "closed",
    retryable: false,
    fatal: true,
  });
  act(() => socket.drop(4003));
  expect(
    screen.getByText("This interview no longer accepts answers"),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Try again" }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Back to interview history" }),
  ).toBeVisible();
});
it("announces completion and opens the report", async () => {
  mount();
  const socket = await connected();
  await listening(socket);
  serve(socket, "state", { state: "transitioning", position: null });
  serve(socket, "state", { state: "completed", position: null });
  serve(socket, "session.completed", { evaluation_status: "pending" });
  act(() => socket.drop(1000));
  expect(screen.getByText("Interview complete")).toBeVisible();
  expect(screen.getByRole("link", { name: "View report" })).toHaveAttribute(
    "href",
    `/reports/${id}`,
  );
  await waitFor(
    () => expect(mocks.replace).toHaveBeenCalledWith(`/reports/${id}`),
    { timeout: 3000 },
  );
});
it("offers a one-tap Play when autoplay is refused, then reports the turn once it ends", async () => {
  const play = vi
    .spyOn(HTMLMediaElement.prototype, "play")
    .mockRejectedValueOnce(new DOMException("Blocked", "NotAllowedError"))
    .mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: vi.fn(() => "blob:turn-1"),
      revokeObjectURL: vi.fn(),
    }),
  );
  mount();
  const socket = await connected();
  serve(socket, "session.sync", syncData());
  serve(
    socket,
    "interviewer.turn",
    textTurn(1, {
      audio: { mime_type: "audio/mpeg", data: "SUQz" },
      audio_status: "ready",
    }),
  );
  const button = await screen.findByRole("button", { name: "Play question" });
  expect(sent(socket, "turn.played")).toEqual([]);
  fireEvent.click(button);
  await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
  const audio = play.mock.contexts[1] as HTMLAudioElement;
  act(() => audio.onplaying?.(new Event("playing")));
  expect(
    screen.getByRole("region", { name: "Interview room" }),
  ).toHaveAttribute("data-performance-state", "speaking");
  act(() => audio.onended?.(new Event("ended")));
  expect(sent(socket, "turn.played")).toHaveLength(1);
});
it("shows the Candidate's own answer in a recruitment transcript", async () => {
  installRecordingFakes();
  mocks.get.mockResolvedValue(ok({ ...details, type: "recruitment" }));
  mount();
  const socket = await connected();
  await listening(socket, { session_type: "recruitment" });
  expect(
    screen.getByText("Your answers are shared with the recruiter only."),
  ).toBeInTheDocument();
  serve(socket, "answer.accepted", {
    position: 1,
    answered_count: 1,
    duplicate: false,
    transcript: "My recruitment answer",
  });
  expect(await screen.findByText("My recruitment answer")).toBeVisible();
});
it("renders room chrome in Vietnamese while the question stays in English", async () => {
  mount("vi");
  expect(await screen.findByText("Phòng luyện tập")).toBeVisible();
  const socket = await connected();
  serve(socket, "session.sync", syncData());
  serve(socket, "interviewer.turn", textTurn(1, { text: "Why Go?" }));
  serve(socket, "state", { state: "listening", position: 1 });
  expect(await screen.findByText("Đến lượt bạn trả lời")).toBeVisible();
  expect(screen.getByText("Câu 1/3")).toBeVisible();
  expect(screen.getAllByText("Why Go?")[0]).toBeVisible();
});

it("drives the avatar mouth and speech motion from the turn whose audio is playing", async () => {
  const play = vi
    .spyOn(HTMLMediaElement.prototype, "play")
    .mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: vi.fn(() => "blob:turn-1"),
      revokeObjectURL: vi.fn(),
    }),
  );
  const lastPerformance = () =>
    (mocks.viewer.mock.lastCall?.[0] as { performance?: AvatarPerformance })
      .performance;
  mount();
  const socket = await connected();
  serve(socket, "session.sync", syncData());
  serve(socket, "interviewer.turn", textTurn(1, { text: "Text only?" }));
  await waitFor(() => expect(mocks.viewer).toHaveBeenCalled());
  expect(lastPerformance()?.speech).toBeUndefined();
  serve(
    socket,
    "interviewer.turn",
    textTurn(2, {
      text: "Why Go?",
      audio: { mime_type: "audio/mpeg", data: "SUQz" },
      audio_status: "ready",
    }),
  );
  await waitFor(() => expect(play).toHaveBeenCalled());
  const audio = play.mock.contexts.at(-1) as HTMLAudioElement;
  act(() => audio.onplaying?.(new Event("playing")));
  await waitFor(() =>
    expect(lastPerformance()).toMatchObject({
      state: "speaking",
      mouth: { sample: expect.any(Function) },
      speech: { audio, text: "Why Go?", words: [] },
    }),
  );
});

it("loads only the owned recruitment presentation grant into the viewer", async () => {
  const access = {
    url: "https://assets.example.test/company.vrm",
    method: "GET",
    headers: { "x-model": "grant" },
    expires_at: "2099-01-01T00:00:00Z",
  };
  mocks.get.mockImplementation(async (path: string) => {
    if (path === `/interviews/${id}/interviewer`)
      return ok({
        name: "Company interviewer",
        voice_name: "Company voice",
        model_access: access,
      });
    if (path === `/interviews/${id}`)
      return ok({ ...details, type: "recruitment" });
    throw new Error("Unexpected path");
  });
  mount();
  await waitFor(() =>
    expect(mocks.viewer).toHaveBeenCalledWith(
      expect.objectContaining({
        access: {
          url: access.url,
          method: "GET",
          headers: access.headers,
          expiresAt: access.expires_at,
        },
      }),
    ),
  );
  expect(
    mocks.get.mock.calls.every(([path]) => !path.includes("inventory")),
  ).toBe(true);
  expect(mocks.post).not.toHaveBeenCalled();
});

it("labels a follow-up and keeps counting core questions, in English and Vietnamese", async () => {
  for (const [locale, progress, label] of [
    ["en", "Question 1 of 3", "Follow-up"],
    ["vi", "Câu 1/3", "Câu hỏi thêm"],
  ] as const) {
    FakeSocket.reset();
    const { unmount } = mount(locale);
    const socket = await connected();
    serve(socket, "session.sync", syncData());
    serve(socket, "interviewer.turn", textTurn(1));
    expect(screen.queryByTestId("follow-up-label")).not.toBeInTheDocument();
    serve(
      socket,
      "interviewer.turn",
      textTurn(2, {
        kind: "follow_up",
        question_number: 1,
        text: "Which algorithm would you pick?",
      }),
    );
    expect(screen.getByText(progress)).toBeVisible();
    expect(screen.getByTestId("follow-up-label")).toHaveTextContent(label);
    // The follow-up question itself stays English in the Vietnamese room.
    expect(
      screen.getAllByText("Which algorithm would you pick?")[0],
    ).toBeVisible();
    serve(socket, "interviewer.turn", textTurn(3, { question_number: 2 }));
    expect(screen.queryByTestId("follow-up-label")).not.toBeInTheDocument();
    unmount();
  }
});

it("greets first and starts the first question only when the candidate is ready, in English and Vietnamese", async () => {
  for (const [locale, intro, ready, voice, typed] of [
    ["en", "Introduction", "I'm ready", "Answer by voice", "Type instead"],
    [
      "vi",
      "Giới thiệu",
      "Tôi đã sẵn sàng",
      "Trả lời bằng giọng nói",
      "Nhập câu trả lời",
    ],
  ] as const) {
    FakeSocket.reset();
    const { unmount } = mount(locale);
    const socket = await connected();
    serve(
      socket,
      "session.sync",
      syncData({ position: 0, question_number: 0 }),
    );
    serve(
      socket,
      "interviewer.turn",
      textTurn(0, {
        kind: "greeting",
        question_number: 0,
        text: "Hi, I'm Minh. Whenever you're ready, let me know and we'll begin.",
      }),
    );
    expect(screen.getByText(intro)).toBeVisible();
    // The greeting takes no answer: no microphone or typed answer, only the ready button.
    await screen.findByRole("button", { name: ready });
    // The greeting is not a question: there is nothing to repeat.
    expect(
      screen.queryByRole("button", {
        name: locale === "en" ? "Repeat question" : "Nhắc lại câu hỏi",
      }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(sent(socket, "turn.played")).toHaveLength(1));
    serve(socket, "state", { state: "listening", position: 0 });
    expect(screen.queryByRole("button", { name: voice })).toBeNull();
    expect(screen.queryByRole("button", { name: typed })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: ready }));
    expect(sent(socket, "ready")).toHaveLength(1);
    expect(sent(socket, "answer.text")).toHaveLength(0);

    serve(socket, "state", { state: "transitioning", position: null });
    serve(socket, "state", { state: "interviewer_speaking", position: 1 });
    serve(socket, "interviewer.turn", textTurn(1));
    expect(screen.queryByRole("button", { name: ready })).toBeNull();
    expect(
      screen.getByText(locale === "en" ? "Question 1 of 3" : "Câu 1/3"),
    ).toBeVisible();
    serve(socket, "state", { state: "listening", position: 1 });
    expect(screen.getByRole("button", { name: voice })).toBeVisible();
    unmount();
  }
});

const ended = {
  id,
  completed_at: "2026-11-03T10:00:00Z",
  end_reason: "left",
  evaluation_status: "pending",
};

it("asks before leaving, then submits at once and opens the report", async () => {
  let finish: (value: unknown) => void = () => {};
  mocks.post.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  mount();
  const socket = await connected();
  await listening(socket);

  fireEvent.click(screen.getByRole("button", { name: "Leave" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Leave and end this interview?",
  });
  expect(dialog).toHaveTextContent("It is not a pause");
  // The line waits for this Candidate's practice price, read when Leave opens; this mock answers every GET
  // with the session, so the price read fails and the default (paid) price keeps the line.
  await waitFor(() =>
    expect(dialog).toHaveTextContent(
      "The coins for this practice are not refunded.",
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Keep interviewing" }));
  expect(mocks.post).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Leave" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Leave and submit" }),
  );
  expect(mocks.post).toHaveBeenCalledWith(
    `/interviews/${id}/complete`,
    undefined,
    expect.anything(),
  );
  expect(await screen.findByText("Submitting your interview…")).toBeVisible();
  expect(screen.getByRole("button", { name: "Submitting…" })).toBeDisabled();

  await act(async () => finish(ok(ended)));
  expect(await screen.findByText("Interview complete")).toBeVisible();
  expect(socket.readyState).toBe(FakeSocket.CLOSED);
  await waitFor(
    () => expect(mocks.replace).toHaveBeenCalledWith(`/reports/${id}`),
    { timeout: 3000 },
  );
  expect(mocks.post).toHaveBeenCalledTimes(1);
});

it("keeps the interview running when leaving fails", async () => {
  mocks.post.mockRejectedValue(new Error("offline"));
  mount();
  const socket = await connected();
  await listening(socket);
  fireEvent.click(screen.getByRole("button", { name: "Leave" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Leave and submit" }),
  );
  expect(await screen.findByText("The interview was not ended")).toBeVisible();
  expect(screen.getByRole("button", { name: "Leave" })).toBeEnabled();
  expect(mocks.replace).not.toHaveBeenCalled();
});

it("leaves a completed interview with a plain link", async () => {
  mocks.get.mockResolvedValue(
    ok({ ...details, completed_at: "2026-11-03T10:00:00Z" }),
  );
  mount();
  expect(await screen.findByRole("link", { name: "Leave" })).toHaveAttribute(
    "href",
    "/history",
  );
});
it("pauses the recording while the question is repeated, and Stop resumes it", async () => {
  installMediaFakes();
  const calls: string[] = [];
  class Recorder {
    static isTypeSupported = () => true;
    state = "inactive";
    mimeType = "audio/webm";
    ondataavailable = null;
    onstop: (() => void) | null = null;
    onerror = null;
    start() {
      this.state = "recording";
      calls.push("start");
    }
    pause() {
      this.state = "paused";
      calls.push("pause");
    }
    resume() {
      this.state = "recording";
      calls.push("resume");
    }
    stop() {
      this.state = "inactive";
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  mount();
  const socket = await connected();
  fireEvent.click(screen.getByRole("button", { name: "Enable microphone" }));
  await screen.findByRole("button", { name: "Mute microphone" });
  await listening(socket);
  await waitFor(() => expect(calls).toEqual(["start"]));

  ask("Repeat question");
  expect(sent(socket, "repeat")).toHaveLength(1);
  await waitFor(() => expect(calls).toEqual(["start", "pause"]));
  openHelp();
  expect(
    screen.getByRole("menuitem", { name: "Repeat question" }),
  ).toHaveAttribute("aria-disabled", "true");
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();

  // A word, not only an icon: a crossed-out speaker reads as "sound is off".
  const stop = screen.getByRole("button", { name: "Stop" });
  expect(stop).toHaveTextContent("Stop");
  fireEvent.click(stop);
  await waitFor(() => expect(calls).toEqual(["start", "pause", "resume"]));
  expect(
    screen.queryByRole("button", { name: "Stop" }),
  ).not.toBeInTheDocument();
});

/** A microphone recorder that hands over a few bytes on stop. */
function installAnswerRecorder() {
  const calls: string[] = [];
  class Recorder {
    static isTypeSupported = () => true;
    state = "inactive";
    mimeType = "audio/webm";
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror = null;
    start() {
      this.state = "recording";
      calls.push("start");
    }
    pause() {
      this.state = "paused";
      calls.push("pause");
    }
    resume() {
      this.state = "recording";
      calls.push("resume");
    }
    stop() {
      this.state = "inactive";
      calls.push("stop");
      this.ondataavailable?.({ data: new Blob(["speech"]) });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  return calls;
}
const draftData = (patch: Record<string, unknown> = {}) => ({
  position: 1,
  transcript: "I build APIs.",
  take: 1,
  duration_ms: 60_000,
  ...patch,
});
/** Records an answer to question 1 and receives its draft. */
async function reviewing(sync: Parameters<typeof syncData>[0] = {}) {
  installMediaFakes();
  const calls = installAnswerRecorder();
  mount();
  const socket = await connected();
  fireEvent.click(screen.getByRole("button", { name: "Enable microphone" }));
  await screen.findByRole("button", { name: "Mute microphone" });
  await listening(socket, sync);
  await waitFor(() => expect(calls).toEqual(["start"]));
  await recordAndReview(socket, draftData());
  return { socket, calls };
}
/** Presses Done and answers the recording with a draft. */
async function recordAndReview(socket: FakeSocket, draft: object) {
  const before = sent(socket, "answer.audio").length;
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() =>
    expect(sent(socket, "answer.audio")).toHaveLength(before + 1),
  );
  const recording = sent(socket, "answer.audio").at(-1);
  serve(socket, "state", { state: "processing", position: 1 });
  serve(socket, "answer.draft", draft, String(recording?.id));
  serve(socket, "state", { state: "listening", position: 1 });
}

it.each([false, true])(
  "keeps the microphone choice between answers (muted: %s)",
  async (muted) => {
    const { socket, calls } = await reviewing();
    if (muted)
      fireEvent.click(screen.getByRole("button", { name: "Mute microphone" }));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    serve(socket, "state", { state: "processing", position: 1 });
    serve(socket, "answer.accepted", {
      position: 1,
      answered_count: 1,
      duplicate: false,
    });
    serve(socket, "interviewer.turn", textTurn(2, { question_number: 2 }));
    expect(calls).toEqual(["start", "stop"]);
    serve(socket, "state", { state: "listening", position: 2 });
    expect(
      screen.getByRole("button", {
        name: muted ? "Unmute microphone" : "Mute microphone",
      }),
    ).toBeVisible();
    expect(calls).toEqual(
      muted ? ["start", "stop"] : ["start", "stop", "start"],
    );
  },
);

it("reviews a spoken answer: record again, add more and confirm", async () => {
  const { socket, calls } = await reviewing();
  expect(screen.getByLabelText("Your answer")).toHaveValue("I build APIs.");
  expect(screen.queryByText(/recordings? left/i)).not.toBeInTheDocument();
  // The microphone never starts over the draft by itself.
  expect(calls).toEqual(["start", "stop"]);

  fireEvent.click(screen.getByRole("button", { name: "Record again" }));
  expect(calls).toEqual(["start", "stop", "start"]);
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(sent(socket, "answer.audio")).toHaveLength(2));
  const again = sent(socket, "answer.audio")[1];
  expect(again.data).toMatchObject({ mode: "replace", base_take: 1 });
  serve(socket, "state", { state: "processing", position: 1 });
  serve(
    socket,
    "error",
    { code: "STT_FAILED", message: "x", retryable: true, fatal: false },
    String(again.id),
  );
  serve(socket, "state", { state: "listening", position: 1 });
  // A failed retake keeps the draft, and the microphone stays off.
  expect(screen.getByLabelText("Your answer")).toHaveValue("I build APIs.");
  expect(calls).toEqual(["start", "stop", "start", "stop"]);

  fireEvent.click(screen.getByRole("button", { name: "Add more" }));
  expect(screen.getByRole("timer")).toHaveTextContent("2:00");
  await recordAndReview(
    socket,
    draftData({ take: 2, transcript: "I build APIs. In Go." }),
  );
  expect(sent(socket, "answer.audio")[2].data).toMatchObject({
    mode: "append",
    base_take: 1,
  });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(sent(socket, "answer.confirm")).toEqual([
    expect.objectContaining({ data: { position: 1, take: 2 } }),
  ]);
});

it("offers record again and add more however late the take", async () => {
  const { socket } = await reviewing();
  fireEvent.click(screen.getByRole("button", { name: "Record again" }));
  // An API that still has the limit may say 0 are left: the room ignores it.
  await recordAndReview(socket, draftData({ take: 12, retakes_left: 0 }));
  expect(screen.getByRole("button", { name: "Record again" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Add more" })).toBeEnabled();
});

it("sends the transcript as the Candidate corrected it", async () => {
  const { socket } = await reviewing();
  type("I build payment APIs.");
  // Speaking on builds on the correction, not on what was heard.
  fireEvent.click(screen.getByRole("button", { name: "Add more" }));
  await recordAndReview(
    socket,
    draftData({ take: 2, transcript: "I build payment APIs. In Go." }),
  );
  expect(sent(socket, "answer.audio")[1].data).toMatchObject({
    mode: "append",
    base_take: 1,
    base_text: "I build payment APIs.",
  });
  expect(screen.getByLabelText("Your answer")).toHaveValue(
    "I build payment APIs. In Go.",
  );
  type("I build payment APIs in Go.");
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(sent(socket, "answer.confirm")).toEqual([
    expect.objectContaining({
      data: { position: 1, take: 2, text: "I build payment APIs in Go." },
    }),
  ]);
});

it("does not carry a correction into a new recording, and never sends an empty one", async () => {
  const { socket } = await reviewing();
  type("Something else");
  fireEvent.click(screen.getByRole("button", { name: "Record again" }));
  await recordAndReview(socket, draftData({ take: 2, transcript: "New." }));
  expect(sent(socket, "answer.audio")[1].data).not.toHaveProperty("base_text");
  expect(screen.getByLabelText("Your answer")).toHaveValue("New.");
  type("  ");
  expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
});

it("stores the corrected text when the interview time is up", async () => {
  const { socket } = await reviewing(deadlineSoon());
  type("I build payment APIs.");
  await waitFor(
    () =>
      expect(sent(socket, "answer.confirm")).toEqual([
        expect.objectContaining({
          data: { position: 1, take: 1, text: "I build payment APIs." },
        }),
      ]),
    { timeout: 3000 },
  );
});

it("confirms the draft by itself once the interview time is up", async () => {
  const now = new Date();
  const { socket } = await reviewing({
    server_time: now.toISOString(),
    deadline: new Date(now.getTime() - 1000).toISOString(),
    time_limit_seconds: 60,
  });
  await waitFor(() => expect(sent(socket, "answer.confirm")).toHaveLength(1));
});

it("does not confirm over a recording that is running at the deadline", async () => {
  const now = new Date();
  const { socket } = await reviewing({
    server_time: now.toISOString(),
    deadline: new Date(now.getTime() + 1500).toISOString(),
    time_limit_seconds: 60,
  });
  fireEvent.click(screen.getByRole("button", { name: "Record again" }));
  await act(() => new Promise((resolve) => setTimeout(resolve, 1800)));
  expect(sent(socket, "answer.confirm")).toHaveLength(0);
});

/** Holds `Blob.arrayBuffer` so a finished recording stays unsent until the test says so. */
function holdAudioReading() {
  let release: (failure?: Error) => void = () => {};
  const gate = new Promise<void>((resolve, reject) => {
    release = (failure) => (failure ? reject(failure) : resolve());
  });
  const read = Blob.prototype.arrayBuffer;
  const spy = vi
    .spyOn(Blob.prototype, "arrayBuffer")
    .mockImplementation(async function (this: Blob) {
      await gate;
      return read.call(this);
    });
  return { release: (failure?: Error) => release(failure), spy };
}
const pass = (ms: number) =>
  act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const deadlineSoon = () => {
  const now = new Date();
  return {
    server_time: now.toISOString(),
    deadline: new Date(now.getTime() + 1500).toISOString(),
    time_limit_seconds: 60,
  };
};

it("does not confirm the old draft while the new recording is being prepared", async () => {
  const { socket } = await reviewing(deadlineSoon());
  fireEvent.click(screen.getByRole("button", { name: "Record again" }));
  const audio = holdAudioReading();
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await pass(1800);
  expect(sent(socket, "answer.confirm")).toHaveLength(0);
  expect(screen.queryByRole("button", { name: "Send" })).toBeNull();

  await act(async () => audio.release());
  await waitFor(() => expect(sent(socket, "answer.audio")).toHaveLength(2));
  expect(sent(socket, "answer.confirm")).toHaveLength(0);
  audio.spy.mockRestore();
});

it("says so and unlocks the draft when a recording cannot be read", async () => {
  await reviewing();
  fireEvent.click(screen.getByRole("button", { name: "Record again" }));
  const audio = holdAudioReading();
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await act(async () => audio.release(new Error("unreadable")));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
  audio.spy.mockRestore();
});

it("keeps the draft locked while leaving and stores it if leaving fails after the deadline", async () => {
  let fail: (reason: Error) => void = () => {};
  mocks.post.mockReturnValue(
    new Promise((_, reject) => {
      fail = reject;
    }),
  );
  const { socket } = await reviewing(deadlineSoon());
  fireEvent.click(screen.getByRole("button", { name: "Leave" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Leave and submit" }),
  );
  expect(
    screen.getByRole("button", { name: "Send", hidden: true }),
  ).toBeDisabled();
  await pass(1800);
  expect(sent(socket, "answer.confirm")).toHaveLength(0);

  await act(async () => fail(new Error("offline")));
  await waitFor(() => expect(sent(socket, "answer.confirm")).toHaveLength(1));
});

it("skips only after confirming, and drops the recording", async () => {
  installMediaFakes();
  const calls = installAnswerRecorder();
  mount();
  const socket = await connected();
  fireEvent.click(screen.getByRole("button", { name: "Enable microphone" }));
  await screen.findByRole("button", { name: "Mute microphone" });
  await listening(socket);
  await waitFor(() => expect(calls).toEqual(["start"]));

  ask("I don't know");
  const dialog = await screen.findByRole("dialog", {
    name: "Skip this question?",
  });
  expect(dialog).toHaveTextContent("counts as 0");
  expect(dialog).toHaveTextContent("What you recorded");
  fireEvent.click(screen.getByRole("button", { name: "Keep answering" }));
  expect(sent(socket, "answer.skip")).toHaveLength(0);
  expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();

  ask("I don't know");
  fireEvent.click(await screen.findByRole("button", { name: "Skip question" }));
  await waitFor(() => expect(sent(socket, "answer.skip")).toHaveLength(1));
  expect(sent(socket, "answer.audio")).toHaveLength(0);
  expect(calls.filter((call) => call === "start")).toHaveLength(1);
});

it("records nothing behind the skip dialog", async () => {
  installMediaFakes();
  const calls = installAnswerRecorder();
  mount();
  const socket = await connected();
  await listening(socket);
  ask("I don't know");
  await screen.findByRole("dialog", { name: "Skip this question?" });
  // The microphone becomes ready while the dialog is open.
  fireEvent.click(
    screen.getByRole("button", { name: "Enable microphone", hidden: true }),
  );
  await screen.findByRole("button", { name: "Mute microphone", hidden: true });
  expect(calls).toEqual([]);
});

/** An analyser whose input level the test sets: silence until `speak()`. */
function installVoice() {
  let amplitude = 0;
  class Context extends EventTarget {
    state = "running";
    createMediaStreamSource() {
      return { connect: vi.fn(), disconnect: vi.fn() };
    }
    createAnalyser() {
      return {
        fftSize: 1024,
        disconnect: vi.fn(),
        getFloatTimeDomainData: (samples: Float32Array) =>
          samples.fill(amplitude),
      };
    }
    resume = () => Promise.resolve();
    close = () => Promise.resolve();
  }
  vi.stubGlobal("AudioContext", Context);
  return {
    speak: () => (amplitude = 0.2),
    hush: () => (amplitude = 0),
  };
}

// Fake minutes run the 50 ms input meter thousands of times: slow on a busy machine.
describe("thinking time and silence", { timeout: 20_000 }, () => {
  const line = "Take your time. Start whenever you're ready.";
  beforeEach(() => {
    vi.useFakeTimers({
      shouldAdvanceTime: true,
      toFake: [
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
        "Date",
        "performance",
      ],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  // The clock also follows real time so that waitFor works. It is frozen while wait() runs: otherwise
  // the time spent rendering on a busy machine is added to the fake time being measured, and a
  // 15 second silence can end after a wait of 14.
  const wait = async (ms: number) => {
    vi.setTimerTickMode("manual");
    try {
      await act(() => vi.advanceTimersByTimeAsync(ms));
    } finally {
      vi.setTimerTickMode("interval");
    }
  };
  const click = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));
  const countdown = () => screen.getByRole("timer").textContent;
  const noPause = () =>
    expect(
      screen.queryByRole("button", { name: "Pause timer" }),
    ).not.toBeInTheDocument();

  /** Question 1 is open and its answer is recording. */
  async function recording(sync: Parameters<typeof syncData>[0] = {}) {
    const { tracks } = installMediaFakes();
    const voice = installVoice();
    const calls = installAnswerRecorder();
    mount();
    const socket = await connected();
    click("Enable microphone");
    await screen.findByRole("button", { name: "Mute microphone" });
    await listening(socket, sync);
    await waitFor(() => expect(calls).toEqual(["start"]));
    return { socket, voice, calls, track: tracks[0] };
  }
  const timeLimit = (ms: number) => ({
    server_time: new Date().toISOString(),
    deadline: new Date(Date.now() + ms).toISOString(),
    time_limit_seconds: 60,
  });
  function answerNudge(socket: FakeSocket, attempt: number, text = line) {
    const asked = sent(socket, "nudge").at(-1);
    serve(
      socket,
      "interviewer.nudge",
      { ...textTurn(1, { text }), attempt },
      String(asked?.id),
    );
  }

  it("holds the countdown while paused, as long as the Candidate wants", async () => {
    const { socket } = await recording();
    await wait(10_000);
    click("Pause timer");
    const held = countdown();
    expect(held).toMatch(/2:50/);
    // Longer than the answer itself may be, with the server answering the client's pings.
    for (let elapsed = 0; elapsed < 240_000; elapsed += 30_000) {
      await wait(30_000);
      serve(socket, "pong", {});
    }
    expect(countdown()).toBe(held);
    expect(
      screen.getByText("Timer paused. Take your time."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "I'm ready" })[0]);
    await wait(5_000);
    expect(countdown()).toMatch(/2:45/);
    // Done also works from a pause.
    click("Pause timer");
    click("Done");
    await waitFor(() => expect(sent(socket, "answer.audio")).toHaveLength(1));
  });

  it("stays paused after the question is repeated", async () => {
    const { calls } = await recording();
    click("Pause timer");
    ask("Repeat question");
    click("Stop");
    await wait(1_000);
    expect(calls).toEqual(["start", "pause"]);
    expect(
      screen.getAllByRole("button", { name: "I'm ready" })[0],
    ).toBeVisible();
  });

  it("reminds once per microphone outage and removes the caption on recovery", async () => {
    const { socket, track } = await recording();
    act(() => track.interrupt(true));
    await wait(2000);
    act(() => track.interrupt(false));
    await wait(2000);
    expect(sent(socket, "nudge")).toHaveLength(0);
    act(() => track.interrupt(true));
    await wait(3100);
    expect(sent(socket, "nudge")).toMatchObject([
      { data: { reason: "mic-lost" } },
    ]);
    const caption = "Could you check your microphone?";
    answerNudge(socket, 1, caption);
    expect(await screen.findByText(caption)).toBeVisible();
    await wait(5000);
    expect(sent(socket, "nudge")).toHaveLength(1);
    act(() => track.interrupt(false));
    await waitFor(() => expect(screen.queryByText(caption)).toBeNull());
    act(() => track.end());
    await wait(3100);
    expect(sent(socket, "nudge")).toHaveLength(2);
  });

  it("holds the recording while the microphone is off", async () => {
    const { socket, calls } = await recording();
    click("Mute microphone");
    await waitFor(() => expect(calls).toEqual(["start", "pause"]));
    expect(
      screen.getByText("Your microphone is off. The timer is paused."),
    ).toBeVisible();
    await wait(60_000);
    expect(sent(socket, "nudge")).toHaveLength(0);
    click("Unmute microphone");
    await waitFor(() => expect(calls).toEqual(["start", "pause", "resume"]));
  });

  it("ends a pause when the interview time is up", async () => {
    const { calls } = await recording(timeLimit(5_000));
    click("Pause timer");
    await wait(6_000);
    await waitFor(() => expect(calls).toEqual(["start", "pause", "resume"]));
    noPause();
  });

  it("says a line after 15 silent seconds and hints at the microphone with the third", async () => {
    const { socket, calls } = await recording();
    await wait(14_000);
    expect(sent(socket, "nudge")).toHaveLength(0);
    await wait(1_500);
    expect(sent(socket, "nudge")).toHaveLength(1);
    answerNudge(socket, 1);
    expect(screen.getByText(line)).toBeVisible();
    // The question stays; a line without speech never held the recording.
    expect(screen.getAllByText("Question 1?")[0]).toBeVisible();
    expect(calls).toEqual(["start"]);

    await wait(15_500);
    answerNudge(socket, 2, "Second line.");
    await wait(15_500);
    answerNudge(socket, 3, "Third line.");
    expect(
      screen.getByText(/Check that the right microphone is selected/),
    ).toBeVisible();
    await wait(60_000);
    expect(sent(socket, "nudge")).toHaveLength(3);
  });

  it.each([
    ["the timer is paused", () => click("Pause timer")],
    ["the microphone is off", () => click("Mute microphone")],
    ["the Candidate is typing", () => typeInstead()],
  ])("sends no nudge while %s", async (_, act_) => {
    const { socket } = await recording();
    act_();
    await wait(60_000);
    expect(sent(socket, "nudge")).toHaveLength(0);
  });

  it("sends no nudge after the interview time is up", async () => {
    const { socket } = await recording(timeLimit(5_000));
    await wait(60_000);
    expect(sent(socket, "nudge")).toHaveLength(0);
  });

  it("sends no nudge once the Candidate has spoken, and drops the caption", async () => {
    const { socket, voice } = await recording();
    await wait(15_500);
    answerNudge(socket, 1);
    voice.speak();
    await wait(2_000);
    voice.hush();
    await wait(60_000);
    expect(sent(socket, "nudge")).toHaveLength(1);
    expect(screen.queryByText(line)).not.toBeInTheDocument();
  });

  it("drops a nudge still on its way when the Candidate starts speaking", async () => {
    const { socket, voice } = await recording();
    await wait(15_500);
    voice.speak();
    await wait(600);
    answerNudge(socket, 1);
    expect(screen.queryByText(line)).not.toBeInTheDocument();
  });

  it("stays paused after the skip dialog is closed", async () => {
    const { calls } = await recording();
    click("Pause timer");
    ask("I don't know");
    await screen.findByRole("dialog", { name: "Skip this question?" });
    click("Keep answering");
    await wait(1_000);
    expect(calls).toEqual(["start", "pause"]);
    expect(
      screen.getAllByRole("button", { name: "I'm ready" })[0],
    ).toBeVisible();
  });

  it("sends no nudge while the skip dialog is open", async () => {
    const { socket } = await recording();
    ask("I don't know");
    await screen.findByRole("dialog", { name: "Skip this question?" });
    await wait(40_000);
    expect(sent(socket, "nudge")).toHaveLength(0);
  });

  /** The browser's audio element, answering `play` as given. */
  function stubAudio(play: () => Promise<void>) {
    const spy = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementation(play);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: vi.fn(() => "blob:speech"),
        revokeObjectURL: vi.fn(),
      }),
    );
    return spy;
  }
  const spokenTurn = (text: string) =>
    textTurn(1, {
      text,
      audio_status: "ready",
      audio: { mime_type: "audio/mpeg", data: "SUQz" },
    });
  const refused = () =>
    Promise.reject(new DOMException("Blocked", "NotAllowedError"));
  /** A nudge with speech. */
  function answerSpokenNudge(socket: FakeSocket, play: () => Promise<void>) {
    const spy = stubAudio(play);
    const asked = sent(socket, "nudge").at(-1);
    serve(
      socket,
      "interviewer.nudge",
      { ...spokenTurn(line), attempt: 1 },
      String(asked?.id),
    );
    return spy;
  }

  it("keeps recording when the browser refuses to play a repeat, and can ask again", async () => {
    const { socket, calls } = await recording();
    const repeat = () => {
      ask("Repeat question");
      serve(
        socket,
        "interviewer.repeat",
        spokenTurn("Once more. Question 1?"),
        String(sent(socket, "repeat").at(-1)?.id),
      );
    };
    const play = stubAudio(refused);
    repeat();
    await wait(100);
    expect(calls.at(-1)).not.toBe("pause");
    // Asking again is a tap, so the browser plays it, and the recording is held while it is heard.
    play.mockImplementation(() => Promise.resolve());
    repeat();
    expect(sent(socket, "repeat")).toHaveLength(2);
    await wait(100);
    expect(calls.at(-1)).toBe("pause");
  });

  it("keeps recording when the browser refuses to play the nudge", async () => {
    const { socket, calls } = await recording();
    await wait(15_500);
    answerSpokenNudge(socket, refused);
    await wait(100);
    expect(calls.at(-1)).not.toBe("pause");
    expect(screen.getByText(line)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Play question" }),
    ).not.toBeInTheDocument();
    const before = countdown();
    await wait(2_000);
    expect(countdown()).not.toBe(before);
  });

  it.each([
    ["the Candidate paused", () => click("Pause timer")],
    ["the microphone was muted", () => click("Mute microphone")],
    ["the Candidate started typing", () => typeInstead()],
    ["the interview time ran out", () => wait(5_000)],
  ])("drops a nudge that arrives after %s", async (name, act_) => {
    const { socket } = await recording(
      name === "the interview time ran out" ? timeLimit(18_000) : {},
    );
    await wait(15_500);
    expect(sent(socket, "nudge")).toHaveLength(1);
    await act_();
    const play = answerSpokenNudge(socket, () => Promise.resolve());
    expect(play).not.toHaveBeenCalled();
    expect(screen.queryByText(line)).not.toBeInTheDocument();
  });

  it("stops a nudge still playing when the interview time runs out", async () => {
    const { socket } = await recording(timeLimit(18_000));
    await wait(15_500);
    answerSpokenNudge(socket, () => Promise.resolve());
    expect(screen.getByRole("button", { name: "Stop" })).toBeVisible();
    await wait(3_000);
    expect(
      screen.queryByRole("button", { name: "Stop" }),
    ).not.toBeInTheDocument();
  });

  it("starts the 15 seconds again after a 100 ms sound", async () => {
    const { socket, voice } = await recording();
    await wait(10_000);
    voice.speak();
    await wait(100);
    voice.hush();
    await wait(14_000);
    expect(sent(socket, "nudge")).toHaveLength(0);
    await wait(1_500);
    expect(sent(socket, "nudge")).toHaveLength(1);
  });

  it("does not take a 700 ms hesitation for an answer", async () => {
    const { socket, voice } = await recording();
    voice.speak();
    await wait(700);
    voice.hush();
    await wait(16_000);
    expect(sent(socket, "nudge")).toHaveLength(1);
  });
});

it.each(["seated", "skip", "escape"])(
  "holds the socket until the Executive entrance ends (%s)",
  async (mode) => {
    mount("en", true);
    const skip = await screen.findByRole("button", { name: "Skip intro" });
    const scene = mocks.viewer.mock.lastCall?.[0].executive;
    expect(scene.entering).toBe(true);
    expect(FakeSocket.instances).toHaveLength(0);
    expect(screen.queryByText("Your turn to answer")).toBeNull();
    expect(
      screen.getByRole("status", { name: "Preparing your interview room…" }),
    ).toBeVisible();
    const transcript = document.getElementById("room-transcript");
    expect(transcript).toHaveAttribute("inert");
    act(() =>
      mocks.viewer.mock.lastCall?.[0].onEnvironmentStatusChange({
        state: "ready",
      }),
    );
    expect(screen.queryByText("Preparing your interview room…")).toBeNull();
    if (mode === "seated") {
      act(() => scene.onSeated());
      expect(screen.getByRole("toolbar")).toBeVisible();
      expect(FakeSocket.instances).toHaveLength(0);
      act(() => scene.finish());
    } else if (mode === "skip") fireEvent.click(skip);
    else fireEvent.keyDown(window, { key: "Escape" });
    const socket = await connected();
    act(() => scene.finish());
    expect(screen.queryByText("Skip intro")).toBeNull();
    expect(mocks.viewer.mock.lastCall?.[0].executive.entering).toBe(false);
    serve(
      socket,
      "session.sync",
      syncData({ position: 0, question_number: 0 }),
    );
    serve(
      socket,
      "interviewer.turn",
      textTurn(0, { kind: "greeting", question_number: 0, text: "Welcome" }),
    );
    await waitFor(() => expect(sent(socket, "turn.played")).toHaveLength(1));
    expect(sent(socket, "ready")).toHaveLength(0);
    serve(socket, "state", { state: "listening", position: 0 });
    fireEvent.click(await screen.findByRole("button", { name: "I'm ready" }));
    expect(sent(socket, "ready")).toHaveLength(1);
    expect(FakeSocket.instances).toHaveLength(1);
  },
);

it("localizes audio settings, self-view, and avatar fallback copy in Vietnamese", async () => {
  mount("vi");
  expect(await screen.findByText("Phòng luyện tập")).toBeVisible();
  expect(
    screen.getByText("Chưa chọn người phỏng vấn ảo cho phòng này."),
  ).toBeVisible();
  // No picture and no reason for one: the room stays free of an empty frame.
  expect(screen.queryByRole("complementary")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Thêm" }));
  expect(await screen.findByText("Đầu vào micro")).toBeVisible();
  expect(screen.getByText("Góc nhìn người phỏng vấn")).toBeVisible();
});

it("offers a history link when the room link is invalid", () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <IntlWrapper locale="en">
        <InterviewRoom interviewId="not-a-uuid" />
      </IntlWrapper>
    </QueryClientProvider>,
  );
  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent("This interview room link is invalid.");
  expect(
    within(alert).getByRole("link", { name: "Back to interview history" }),
  ).toHaveAttribute("href", "/history");
});

describe("live caption", () => {
  /** Records question 1 with the browser recognizer available. */
  async function recordingWithCaption() {
    FakeRecognition.instances = [];
    vi.stubGlobal("webkitSpeechRecognition", FakeRecognition);
    installMediaFakes();
    const calls = installAnswerRecorder();
    mount();
    const socket = await connected();
    fireEvent.click(screen.getByRole("button", { name: "Enable microphone" }));
    await screen.findByRole("button", { name: "Mute microphone" });
    await listening(socket);
    await waitFor(() => expect(calls).toEqual(["start"]));
    await waitFor(() => expect(FakeRecognition.last()?.started).toBe(1));
    return { socket, calls };
  }

  it("shows what the browser hears while recording and hands over to the draft", async () => {
    const { socket } = await recordingWithCaption();
    expect(FakeRecognition.last()).toMatchObject({ lang: "en-US" });
    act(() => FakeRecognition.last()!.emit(["I build", false]));
    expect(screen.getByText("I build")).toBeVisible();

    await recordAndReview(socket, draftData());
    await waitFor(() =>
      expect(screen.queryByText("I build")).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText("Your answer")).toHaveValue("I build APIs.");
    // The caption never crosses the socket.
    expect(JSON.stringify(socket.sentMessages())).not.toContain('I build"');
  });

  it("starts a fresh caption for each take", async () => {
    const { socket } = await recordingWithCaption();
    act(() => FakeRecognition.last()!.emit(["I build", true]));
    await recordAndReview(socket, draftData());
    act(() => FakeRecognition.last()!.end());
    fireEvent.click(screen.getByRole("button", { name: "Record again" }));
    await waitFor(() => expect(FakeRecognition.instances).toHaveLength(2));
    act(() => FakeRecognition.last()!.emit(["In Go", false]));
    expect(screen.getByText("In Go")).toBeVisible();
    expect(screen.queryByText("I build")).not.toBeInTheDocument();
  });

  it("stops listening while the question is repeated", async () => {
    const { socket } = await recordingWithCaption();
    const recognition = FakeRecognition.last()!;
    ask("Repeat question");
    expect(sent(socket, "repeat")).toHaveLength(1);
    await waitFor(() => expect(recognition.stopped).toBe(1));
  });

  it("shows no caption without a recognizer", async () => {
    installMediaFakes();
    const calls = installAnswerRecorder();
    mount();
    const socket = await connected();
    fireEvent.click(screen.getByRole("button", { name: "Enable microphone" }));
    await screen.findByRole("button", { name: "Mute microphone" });
    await listening(socket);
    await waitFor(() => expect(calls).toEqual(["start"]));
    expect(screen.queryByLabelText("Live caption")).not.toBeInTheDocument();
  });
});

it.each(["timed_out", "stopped_early"] as const)(
  "keeps the farewell visible for a live %s ending",
  async (reason) => {
    mount();
    const socket = await connected();
    await listening(socket);
    act(() => {
      const viewer = mocks.viewer.mock.lastCall?.[0];
      viewer.onReadyChange(true);
      viewer.onEnvironmentStatusChange({ state: "ready" });
    });
    vi.useFakeTimers();
    try {
      serve(socket, "state", { state: "completed", position: null });
      serve(socket, "session.completed", {
        evaluation_status: "pending",
        end_reason: reason,
      });
      expect(mocks.viewer.mock.lastCall?.[0].executive.farewell).toBe(true);
      act(() => {
        vi.advanceTimersByTime(1600);
      });
      expect(mocks.replace).not.toHaveBeenCalled();
      expect(mocks.get).toHaveBeenCalledWith(
        `/interviews/${id}/report`,
        expect.objectContaining({ signal: expect.anything() }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Skip" }));
      expect(mocks.replace).toHaveBeenCalledWith(`/reports/${id}`);
    } finally {
      vi.useRealTimers();
    }
  },
);
