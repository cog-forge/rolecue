import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SPEECH_TEST_MS,
  useSpeechTest,
} from "@/features/interview-setup/lib/use-speech-test";

const mocks = vi.hoisted(() => ({ checkSpeech: vi.fn() }));
vi.mock("@/features/interview-setup/api/speech-check", () => ({
  checkSpeech: mocks.checkSpeech,
}));

// A recorder that hands over one chunk when it stops, like the browser's.
const recorders: FakeRecorder[] = [];
class FakeRecorder {
  static supported = new Set(["audio/webm;codecs=opus", "audio/webm"]);
  static isTypeSupported = (type: string) => FakeRecorder.supported.has(type);
  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  chunk = new Blob(["audio"], { type: "audio/webm" });
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  start = vi.fn(() => {
    this.state = "recording";
  });
  stop = vi.fn(() => {
    this.state = "inactive";
    this.ondataavailable?.({ data: this.chunk });
    this.onstop?.();
  });
  constructor(
    readonly stream: MediaStream,
    options: { mimeType: string },
  ) {
    this.mimeType = options.mimeType;
    recorders.push(this);
  }
}

const stream = {} as MediaStream;

beforeEach(() => {
  vi.useFakeTimers();
  recorders.length = 0;
  FakeRecorder.supported = new Set(["audio/webm;codecs=opus", "audio/webm"]);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  mocks.checkSpeech.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function elapse(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("useSpeechTest", () => {
  it("records for four seconds, checks the recording, then shows the words", async () => {
    mocks.checkSpeech.mockResolvedValue({ status: "ok", text: "hello there" });
    const { result } = renderHook(() => useSpeechTest(stream));
    expect(result.current.state).toBe("idle");
    act(() => result.current.start());
    expect(result.current.state).toBe("listening");
    expect(recorders[0].mimeType).toBe("audio/webm;codecs=opus");
    await elapse(SPEECH_TEST_MS - 1);
    expect(result.current.state).toBe("listening");
    await elapse(1);
    expect(mocks.checkSpeech).toHaveBeenCalledTimes(1);
    expect(mocks.checkSpeech.mock.calls[0][0]).toBeInstanceOf(Blob);
    expect(result.current.state).toBe("ok");
    expect(result.current.text).toBe("hello there");
  });

  it.each(["no_speech", "unavailable"] as const)(
    "maps %s through",
    async (status) => {
      mocks.checkSpeech.mockResolvedValue({ status });
      const { result } = renderHook(() => useSpeechTest(stream));
      act(() => result.current.start());
      await elapse(SPEECH_TEST_MS);
      expect(result.current.state).toBe(status);
      expect(result.current.text).toBeNull();
    },
  );

  it("reports an error when the request fails, and allows another try", async () => {
    mocks.checkSpeech.mockRejectedValueOnce(new Error("network"));
    const { result } = renderHook(() => useSpeechTest(stream));
    act(() => result.current.start());
    await elapse(SPEECH_TEST_MS);
    expect(result.current.state).toBe("error");
    mocks.checkSpeech.mockResolvedValue({ status: "ok", text: "again" });
    act(() => result.current.start());
    await elapse(SPEECH_TEST_MS);
    expect(result.current.state).toBe("ok");
  });

  it("treats an empty recording as no speech without calling the server", async () => {
    const { result } = renderHook(() => useSpeechTest(stream));
    act(() => result.current.start());
    recorders[0].chunk = new Blob([], { type: "audio/webm" });
    await elapse(SPEECH_TEST_MS);
    expect(mocks.checkSpeech).not.toHaveBeenCalled();
    expect(result.current.state).toBe("no_speech");
  });

  it("ignores a second start while one is running", async () => {
    mocks.checkSpeech.mockResolvedValue({ status: "ok", text: "once" });
    const { result } = renderHook(() => useSpeechTest(stream));
    act(() => {
      result.current.start();
      result.current.start();
    });
    expect(recorders).toHaveLength(1);
    await elapse(SPEECH_TEST_MS);
    act(() => result.current.start());
    expect(recorders).toHaveLength(2);
  });

  it("does nothing without a stream", () => {
    const { result } = renderHook(() => useSpeechTest(null));
    act(() => result.current.start());
    expect(recorders).toHaveLength(0);
    expect(result.current.state).toBe("idle");
  });

  it("is unsupported without MediaRecorder or without a usable type", () => {
    FakeRecorder.supported = new Set();
    const none = renderHook(() => useSpeechTest(stream));
    expect(none.result.current.supported).toBe(false);
    vi.stubGlobal("MediaRecorder", undefined);
    const missing = renderHook(() => useSpeechTest(stream));
    expect(missing.result.current.supported).toBe(false);
  });

  it("is supported when a type is usable", () => {
    const { result } = renderHook(() => useSpeechTest(stream));
    expect(result.current.supported).toBe(true);
  });

  it("stops recording and aborts the request when the page is left", async () => {
    let signal: AbortSignal | undefined;
    mocks.checkSpeech.mockImplementation((_audio: Blob, s?: AbortSignal) => {
      signal = s;
      return new Promise(() => {});
    });
    const view = renderHook(() => useSpeechTest(stream));
    act(() => view.result.current.start());
    view.unmount();
    expect(recorders[0].stop).toHaveBeenCalled();
    expect(mocks.checkSpeech).not.toHaveBeenCalled();

    const second = renderHook(() => useSpeechTest(stream));
    act(() => second.result.current.start());
    await elapse(SPEECH_TEST_MS);
    expect(signal?.aborted).toBe(false);
    second.unmount();
    expect(signal?.aborted).toBe(true);
  });

  it("reset returns to idle and cancels a running check", async () => {
    mocks.checkSpeech.mockResolvedValue({ status: "ok", text: "late" });
    const { result } = renderHook(() => useSpeechTest(stream));
    act(() => result.current.start());
    act(() => result.current.reset());
    expect(result.current.state).toBe("idle");
    await elapse(SPEECH_TEST_MS);
    expect(result.current.state).toBe("idle");
    expect(mocks.checkSpeech).not.toHaveBeenCalled();
  });

  it("drops a recording in progress when the stream goes away", () => {
    const { result, rerender } = renderHook(
      ({ s }: { s: MediaStream | null }) => useSpeechTest(s),
      { initialProps: { s: stream as MediaStream | null } },
    );
    act(() => result.current.start());
    rerender({ s: null });
    expect(result.current.state).toBe("idle");
    expect(recorders[0].stop).toHaveBeenCalled();
  });
});
