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

// Voice interruption (KAN-419): the session says which interviewer speech the room may listen over, and a
// voice ask travels on the clarify command.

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

describe("voice interruption", () => {
  it("is offered only when the server says so", () => {
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData());
    expect(t.view().voiceInterrupt).toBe(false);
    t.transport.emit("session.sync", { ...syncData(), voice_interrupt: true });
    expect(t.view().voiceInterrupt).toBe(true);
  });

  it("marks a question as listenable while it plays, and not after", () => {
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData());
    t.transport.emit("interviewer.turn", textTurn(1, audible));
    expect(t.view().voiceTurn?.position).toBe(1);
    t.done.at(-1)?.();
    expect(t.view().voiceTurn).toBeNull();
  });

  it("never listens over the greeting or a nudge", () => {
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData({ position: 0 }));
    t.transport.emit(
      "interviewer.turn",
      textTurn(0, { ...audible, kind: "greeting" }),
    );
    expect(t.view().voiceTurn).toBeNull();
  });

  it("listens over a clarification and stops with Stop", () => {
    t.toListening(1);
    expect(t.session.clarifyQuestion()).toBe(true);
    t.transport.emit("interviewer.clarify", clarification(), "id-2");
    expect(t.view().voiceTurn?.text).toBe(said);
    t.session.stopSpeaking();
    expect(t.view().voiceTurn).toBeNull();
  });

  it("sends the voice ask, trimmed, on clarify", () => {
    t.toListening(1);
    expect(t.session.clarifyQuestion("  Do you mean Kafka?  ")).toBe(true);
    expect(sentOf(t.transport.sent, "clarify")).toEqual([
      {
        id: "id-2",
        type: "clarify",
        data: { position: 1, ask: "Do you mean Kafka?" },
      },
    ]);
    expect(t.view().voiceTurn).toBeNull();
  });
});
