import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ListenEvent } from "@/features/interview/audio/listen-transport";
import { InterviewerPlaybackProvider } from "@/features/interview/playback/interviewer-playback";
import type {
  InterviewSession,
  InterviewSessionView,
} from "@/features/interview/session/interview-session";
import { useVoiceInterrupt } from "@/features/interview/session/use-voice-interrupt";
import { textTurn } from "../transport/fake-socket";

const listen = vi.hoisted(() => ({
  onEvent: null as ((event: ListenEvent) => void) | null,
  url: "",
  transport: {
    start: vi.fn(),
    stop: vi.fn(),
    sendPcm: vi.fn(),
    close: vi.fn(),
  },
  capture: { stop: vi.fn() },
  supported: true,
}));
vi.mock("@/features/interview/audio/listen-transport", async (original) => ({
  ...(await original<object>()),
  createListenTransport: (
    url: string,
    onEvent: (event: ListenEvent) => void,
  ) => {
    listen.url = url;
    listen.onEvent = onEvent;
    return listen.transport;
  },
}));
vi.mock("@/features/interview/audio/pcm-capture", () => ({
  pcmCaptureSupported: () => listen.supported,
  createPcmCapture: () => listen.capture,
}));

const stream = {} as MediaStream;
const session = {
  clarifyQuestion: vi.fn(() => true),
  repeatQuestion: vi.fn(() => true),
  stopSpeaking: vi.fn(),
} as unknown as InterviewSession;

function view(patch: Partial<InterviewSessionView> = {}) {
  return {
    sessionType: "practice",
    connection: "connected",
    voiceInterrupt: true,
    voiceTurn: null,
    ...patch,
  } as InterviewSessionView;
}

function render(
  initial: InterviewSessionView,
  media: MediaStream | null = stream,
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <InterviewerPlaybackProvider>{children}</InterviewerPlaybackProvider>
  );
  return renderHook(
    ({ v }: { v: InterviewSessionView }) =>
      useVoiceInterrupt({
        interviewId: "i-1",
        view: v,
        session,
        stream: media,
      }),
    { wrapper, initialProps: { v: initial } },
  );
}

beforeEach(() => {
  localStorage.clear();
  listen.onEvent = null;
  listen.supported = true;
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());

describe("useVoiceInterrupt", () => {
  it("opens nothing when the server does not offer it, in recruitment or without a microphone", () => {
    render(view({ voiceInterrupt: false }));
    render(view({ sessionType: "recruitment" }));
    render(view(), null);
    listen.supported = false;
    const { result } = render(view());
    expect(listen.onEvent).toBeNull();
    expect(result.current.offered).toBe(false);
  });

  it("listens only while a listenable turn plays", () => {
    const { rerender, result } = render(view());
    expect(result.current).toMatchObject({ offered: true, enabled: true });
    expect(listen.url).toMatch(/\/interviews\/i-1\/listen$/);
    rerender({ v: view({ voiceTurn: textTurn(2) }) });
    expect(listen.transport.start).toHaveBeenCalledWith(2);
    rerender({ v: view({ voiceTurn: null }) });
    expect(listen.transport.stop).toHaveBeenCalled();
  });

  it("turns a voice ask into a clarify and a repeat request into a repeat", () => {
    render(view({ voiceTurn: textTurn(1) }));
    act(() =>
      listen.onEvent?.({ type: "transcript", text: "Do you mean the cache?" }),
    );
    expect(session.stopSpeaking).toHaveBeenCalled();
    expect(session.clarifyQuestion).toHaveBeenCalledWith(
      "Do you mean the cache?",
    );
    act(() =>
      listen.onEvent?.({ type: "transcript", text: "Could you repeat that?" }),
    );
    expect(session.repeatQuestion).toHaveBeenCalled();
  });

  it("closes the socket when the connection drops and hides the toggle once unavailable", () => {
    const { rerender, result } = render(view());
    rerender({ v: view({ connection: "reconnecting" }) });
    expect(listen.transport.close).toHaveBeenCalledTimes(1);
    expect(listen.capture.stop).toHaveBeenCalledTimes(1);
    rerender({ v: view() });
    act(() => listen.onEvent?.({ type: "unavailable", reason: "quota" }));
    expect(result.current.offered).toBe(false);
  });

  it("remembers the Candidate's toggle", () => {
    const { result } = render(view());
    act(() => result.current.setEnabled(false));
    expect(result.current.enabled).toBe(false);
    expect(listen.transport.close).toHaveBeenCalled();
    const again = render(view());
    expect(again.result.current.enabled).toBe(false);
  });
});
