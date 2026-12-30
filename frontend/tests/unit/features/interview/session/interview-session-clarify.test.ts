import { beforeEach, describe, expect, it, vi } from "vitest";
import { createInterviewSession } from "@/features/interview/session/interview-session";
import type {
  ConnectionStatus,
  InterviewTransport,
} from "@/features/interview/transport/interview-transport";
import {
  parseServerMessage,
  type ClientMessage,
  type InterviewerTurn,
  type ServerMessage,
} from "@/features/interview/transport/protocol";
import { serverMessage, syncData, textTurn } from "../transport/fake-socket";

// Clarifying a question (KAN-414): a request that is spoken like a repeat but is its own command and caption.

function setup() {
  const messages = new Set<(message: ServerMessage) => void>();
  const statuses = new Set<(status: ConnectionStatus) => void>();
  let seq = 0;
  const transport = {
    open: true,
    sent: [] as ClientMessage[],
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(),
    send(message: ClientMessage) {
      if (!transport.open) return false;
      transport.sent.push(message);
      return true;
    },
    subscribe(listener: (message: ServerMessage) => void) {
      messages.add(listener);
      return () => messages.delete(listener);
    },
    subscribeStatus(listener: (status: ConnectionStatus) => void) {
      statuses.add(listener);
      return () => statuses.delete(listener);
    },
    subscribeEnd() {
      return () => {};
    },
    emit(type: string, data: unknown, replyTo?: string) {
      const parsed = parseServerMessage(
        serverMessage(type, data, ++seq, { replyTo }),
      );
      if (!parsed.success) throw new Error(parsed.error);
      messages.forEach((listener) => listener(parsed.message));
    },
    status(status: ConnectionStatus) {
      transport.open = status === "connected";
      statuses.forEach((listener) => listener(status));
    },
  };
  const typed: InterviewTransport<ServerMessage, ClientMessage> = transport;
  const done: (() => void)[] = [];
  const playback = {
    play: vi.fn((turn: InterviewerTurn, onDone: () => void) => {
      void turn;
      done.push(onDone);
    }),
    stop: vi.fn(),
  };
  let ids = 0;
  const session = createInterviewSession({
    transport: typed,
    playback,
    endSession: vi.fn(),
    newId: () => `id-${++ids}`,
  });
  session.start();
  const view = () => session.getSnapshot();
  function toListening(position = 1) {
    transport.status("connected");
    transport.emit("session.sync", syncData({ position }));
    transport.emit("interviewer.turn", textTurn(position));
    done.at(-1)?.();
    transport.emit("state", { state: "listening", position });
  }
  return { session, transport, playback, done, view, toListening };
}
const sentOf = (sent: ClientMessage[], type: ClientMessage["type"]) =>
  sent.filter((message) => message.type === type);

const audible = {
  audio_status: "ready" as const,
  audio: { mime_type: "audio/wav", data: "AAAA" },
};
const said = "Sure, let me put it another way. What does a cache do?";
const clarification = (extra: Partial<InterviewerTurn> = {}) => ({
  ...textTurn(1, { ...audible, text: said, ...extra }),
  mode: "rephrased" as const,
});

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

describe("clarify", () => {
  it("asks the server, plays the clarification and keeps the question and the transcript", () => {
    t.toListening(1);
    expect(t.session.clarifyQuestion()).toBe(true);
    expect(sentOf(t.transport.sent, "clarify")).toEqual([
      { id: "id-2", type: "clarify", data: { position: 1 } },
    ]);
    expect(t.view()).toMatchObject({ repeat: "requested", clarifying: true });
    // One aside at a time: neither button works while it is out.
    expect(t.session.clarifyQuestion()).toBe(false);
    expect(t.session.repeatQuestion()).toBe(false);

    t.transport.emit("interviewer.clarify", clarification(), "id-2");
    expect(t.view().repeat).toBe("playing");
    expect(t.view().clarifyLine).toEqual({
      position: 1,
      mode: "rephrased",
      text: said,
    });
    expect(t.playback.play).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: said }),
      expect.any(Function),
    );
    expect(t.view().turn?.text).toBe("Question 1?");
    expect(t.view().transcript).toHaveLength(1);

    t.done.at(-1)?.();
    expect(t.view()).toMatchObject({
      repeat: "idle",
      clarifying: false,
      phase: "LISTENING",
    });
    expect(sentOf(t.transport.sent, "turn.played")).toHaveLength(1);
  });

  it("shows a clarification the server could not speak and plays nothing", () => {
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData());
    t.transport.emit("interviewer.turn", textTurn(1, audible));
    t.session.clarifyQuestion();
    const plays = t.playback.play.mock.calls.length;
    t.transport.emit(
      "interviewer.clarify",
      clarification({ audio_status: "unavailable", audio: null }),
      "id-1",
    );
    // The question's own audio is never a stand-in: it would not say the new words.
    expect(t.playback.play).toHaveBeenCalledTimes(plays);
    expect(t.view().clarifyLine?.text).toBe(said);
    expect(t.view()).toMatchObject({ repeat: "idle", clarifying: false });
    // The asked-for turn counts as played, like after a repeat.
    expect(sentOf(t.transport.sent, "turn.played")).toHaveLength(1);
  });

  it("drops the caption when the next question arrives", () => {
    t.toListening(1);
    t.session.clarifyQuestion();
    t.transport.emit("interviewer.clarify", clarification(), "id-2");
    t.done.at(-1)?.();
    t.transport.emit("interviewer.turn", textTurn(2));
    expect(t.view().clarifyLine).toBeNull();
  });

  it("ignores a clarification after Stop or for another command", () => {
    t.toListening(1);
    t.session.clarifyQuestion();
    t.session.stopSpeaking();
    const plays = t.playback.play.mock.calls.length;
    t.transport.emit("interviewer.clarify", clarification(), "id-2");
    expect(t.playback.play).toHaveBeenCalledTimes(plays);
    expect(t.view()).toMatchObject({ repeat: "idle", clarifyLine: null });
  });

  it("drops a request the connection lost and asks for none while offline", () => {
    t.toListening(1);
    t.session.clarifyQuestion();
    t.transport.status("disconnected");
    expect(t.view()).toMatchObject({ repeat: "idle", clarifying: false });
    expect(t.session.clarifyQuestion()).toBe(false);
  });

  it("goes back to idle when the server refuses", () => {
    t.toListening(1);
    t.session.clarifyQuestion();
    t.transport.emit(
      "error",
      { code: "INVALID_STATE", message: "x", retryable: false, fatal: false },
      "id-2",
    );
    expect(t.view()).toMatchObject({ repeat: "idle", clarifying: false });
  });

  it("stops the clarification when the answer is sent", () => {
    t.toListening(1);
    t.session.clarifyQuestion();
    t.transport.emit("interviewer.clarify", clarification(), "id-2");
    t.playback.stop.mockClear();
    expect(t.session.submitText("done")).toBe(true);
    expect(t.playback.stop).toHaveBeenCalled();
    expect(t.view()).toMatchObject({ repeat: "idle", clarifying: false });
  });

  it("does not clarify the greeting", () => {
    t.transport.status("connected");
    t.transport.emit(
      "session.sync",
      syncData({ position: 0, question_number: 0 }),
    );
    t.transport.emit(
      "interviewer.turn",
      textTurn(0, { kind: "greeting", question_number: 0 }),
    );
    expect(t.session.clarifyQuestion()).toBe(false);
    expect(sentOf(t.transport.sent, "clarify")).toHaveLength(0);
  });

  it("tracks remaining clarifications, disables clarify when exhausted, and flags model failure", () => {
    t.toListening(1);
    t.session.clarifyQuestion();
    t.transport.emit(
      "interviewer.clarify",
      { ...clarification(), remaining: 1 },
      "id-2",
    );
    expect(t.view()).toMatchObject({
      clarifyRemaining: 1,
      clarifyStatus: "idle",
    });
    t.done.at(-1)?.();

    t.session.clarifyQuestion();
    t.transport.emit(
      "interviewer.clarify",
      {
        ...clarification({ mode: "original" } as Partial<InterviewerTurn>),
        mode: "original",
        reason: "model_unavailable",
        remaining: 1,
      },
      "id-3",
    );
    expect(t.view()).toMatchObject({
      clarifyRemaining: 1,
      clarifyStatus: "failed",
    });
    t.done.at(-1)?.();

    t.session.clarifyQuestion();
    t.transport.emit(
      "interviewer.clarify",
      { ...clarification(), reason: "cap_reached", remaining: 0 },
      "id-4",
    );
    expect(t.view()).toMatchObject({
      clarifyRemaining: 0,
      clarifyStatus: "exhausted",
    });
    t.done.at(-1)?.();
    expect(t.session.clarifyQuestion()).toBe(false);

    // Resets on the next question.
    t.transport.emit("interviewer.turn", textTurn(2));
    expect(t.view()).toMatchObject({
      clarifyRemaining: null,
      clarifyStatus: "idle",
    });
  });

  it("clears the clarification caption and shows the spoken repeat text when Repeat follows Explain", () => {
    t.toListening(1);
    t.session.clarifyQuestion();
    t.transport.emit("interviewer.clarify", clarification(), "id-2");
    t.done.at(-1)?.();
    expect(t.view().clarifyLine?.text).toBe(said);

    expect(t.session.repeatQuestion()).toBe(true);
    expect(t.view().clarifyLine).toBeNull();
    expect(t.view().repeatLine).toBeNull();

    const repeated = "Sure, let me repeat that. Question 1?";
    t.transport.emit(
      "interviewer.repeat",
      textTurn(1, { ...audible, text: repeated }),
      "id-3",
    );
    expect(t.view().clarifyLine).toBeNull();
    expect(t.view().repeatLine).toEqual({ position: 1, text: repeated });
    t.done.at(-1)?.();

    // When TTS fails on repeat and falls back to the turn's audio, repeatLine uses the turn's own text.
    expect(t.session.repeatQuestion()).toBe(true);
    t.transport.emit(
      "interviewer.repeat",
      textTurn(1, {
        audio_status: "unavailable",
        audio: null,
        text: "Unused lead",
      }),
      "id-4",
    );
    expect(t.view().repeatLine).toEqual({ position: 1, text: "Question 1?" });
  });
});
