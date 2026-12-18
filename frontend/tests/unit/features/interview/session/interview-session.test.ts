import { AxiosError, AxiosHeaders } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLOSING_CAP_MS,
  createInterviewSession,
} from "@/features/interview/session/interview-session";
import type {
  ConnectionStatus,
  InterviewTransport,
  TransportEnd,
} from "@/features/interview/transport/interview-transport";
import {
  parseServerMessage,
  type ClientMessage,
  type InterviewerTurn,
  type ServerMessage,
} from "@/features/interview/transport/protocol";
import { serverMessage, syncData, textTurn } from "../transport/fake-socket";

function fakeTransport() {
  const messages = new Set<(message: ServerMessage) => void>();
  const statuses = new Set<(status: ConnectionStatus) => void>();
  const ends = new Set<(end: TransportEnd) => void>();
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
    subscribeEnd(listener: (end: TransportEnd) => void) {
      ends.add(listener);
      return () => ends.delete(listener);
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
    end(end: TransportEnd) {
      transport.open = false;
      statuses.forEach((listener) => listener("disconnected"));
      ends.forEach((listener) => listener(end));
    },
  };
  const typed: InterviewTransport<ServerMessage, ClientMessage> = transport;
  return { transport, typed };
}

function setup(sessionType: "practice" | "recruitment" = "practice") {
  const { transport, typed } = fakeTransport();
  const done: (() => void)[] = [];
  const playback = {
    play: vi.fn((turn: InterviewerTurn, onDone: () => void) => {
      void turn;
      done.push(onDone);
    }),
    stop: vi.fn(),
  };
  let ids = 0;
  const endSession = vi.fn(async () => ({
    id: "00000000-0000-4000-8000-000000000001",
    completed_at: "2026-11-03T10:00:00Z",
    end_reason: "left" as const,
    evaluation_status: "pending" as const,
  }));
  const session = createInterviewSession({
    transport: typed,
    playback,
    endSession,
    newId: () => `id-${++ids}`,
  });
  const view = () => session.getSnapshot();
  /** Connect, sync on question `position`, play its turn to the end and listen. */
  function toListening(position = 1, answered = position - 1) {
    transport.status("connected");
    transport.emit(
      "session.sync",
      syncData({
        session_type: sessionType,
        position,
        answered_count: answered,
      }),
    );
    transport.emit("interviewer.turn", textTurn(position));
    done.at(-1)?.();
    transport.emit("state", { state: "listening", position });
  }
  session.start();
  return { session, transport, playback, done, view, toListening, endSession };
}
const sentOf = (sent: ClientMessage[], type: ClientMessage["type"]) =>
  sent.filter((message) => message.type === type);

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

describe("server-driven phases", () => {
  it("follows the server from connect to listening", () => {
    expect(t.view().phase).toBe("CONNECTING");
    expect(t.transport.connect).toHaveBeenCalledTimes(1);
    t.transport.status("connected");
    expect(t.view().phase).toBe("CONNECTING");
    t.transport.emit("session.sync", syncData({ question_count: 8 }));
    expect(t.view()).toMatchObject({
      phase: "ASSET_LOADING",
      sessionType: "practice",
      position: 1,
      questionCount: 8,
    });
    t.transport.emit("interviewer.turn", textTurn(1, { question_count: 8 }));
    expect(t.view().phase).toBe("INTERVIEWER_SPEAKING");
    expect(t.playback.play).toHaveBeenCalledTimes(1);
    expect(t.view().transcript).toEqual([
      { id: "question-1:core:1", speaker: "interviewer", text: "Question 1?" },
    ]);
    expect(t.transport.sent).toEqual([]);
    t.done[0]();
    expect(t.transport.sent).toEqual([
      { id: "id-1", type: "turn.played", data: { position: 1 } },
    ]);
    t.transport.emit("state", { state: "listening", position: 1 });
    expect(t.view().phase).toBe("LISTENING");
  });

  it("walks an answer through processing, transitioning and the next turn", () => {
    t.toListening();
    expect(t.session.submitText("  My answer  ")).toBe(true);
    expect(sentOf(t.transport.sent, "answer.text")).toEqual([
      {
        id: "id-2",
        type: "answer.text",
        data: { position: 1, text: "My answer" },
      },
    ]);
    expect(t.view().sending).toBe(true);
    t.transport.emit("state", { state: "processing", position: 1 }, "id-2");
    expect(t.view().phase).toBe("PROCESSING_ANSWER");
    t.transport.emit(
      "answer.accepted",
      {
        position: 1,
        answered_count: 1,
        duplicate: false,
        transcript: "My answer",
      },
      "id-2",
    );
    expect(t.view()).toMatchObject({ answeredCount: 1, sending: false });
    t.transport.emit("state", { state: "transitioning", position: null });
    expect(t.view().phase).toBe("TRANSITIONING");
    t.transport.emit("state", { state: "interviewer_speaking", position: 2 });
    expect(t.view()).toMatchObject({
      phase: "INTERVIEWER_SPEAKING",
      position: 2,
    });
    t.transport.emit("interviewer.turn", textTurn(2));
    expect(t.playback.play).toHaveBeenCalledTimes(2);
    expect(t.view().transcript.map((entry) => entry.id)).toEqual([
      "question-1:core:1",
      "answer-1",
      "question-2:core:2",
    ]);
  });

  it("answers a follow-up at its own position while progress stays on its core question", () => {
    t.toListening();
    t.session.submitText("Token bucket");
    t.transport.emit(
      "answer.accepted",
      { position: 1, answered_count: 1, duplicate: false },
      "id-2",
    );
    t.transport.emit("state", { state: "transitioning", position: null });
    t.transport.emit("state", { state: "interviewer_speaking", position: 2 });
    t.transport.emit(
      "interviewer.turn",
      textTurn(2, { kind: "follow_up", question_number: 1 }),
    );
    expect(t.view()).toMatchObject({ position: 2, questionNumber: 1 });
    expect(t.view().turn?.kind).toBe("follow_up");
    t.done.at(-1)?.();
    t.transport.emit("state", { state: "listening", position: 2 });
    expect(t.session.submitText("Because of bursts")).toBe(true);
    expect(sentOf(t.transport.sent, "answer.text").at(-1)).toMatchObject({
      data: { position: 2, text: "Because of bursts" },
    });
  });

  it("drops a pending follow-up answer when an older server reuses its position", () => {
    t.toListening();
    t.session.submitText("Token bucket");
    t.transport.emit(
      "answer.accepted",
      { position: 1, answered_count: 1, duplicate: false },
      "id-2",
    );
    t.transport.emit(
      "interviewer.turn",
      textTurn(2, {
        kind: "follow_up",
        question_number: 1,
        text: "Why a bucket?",
      }),
    );
    t.done.at(-1)?.();
    t.transport.emit("state", { state: "listening", position: 2 });
    // The follow-up answer goes out, then the socket drops before it is stored.
    expect(t.session.submitText("Because of bursts")).toBe(true);
    t.transport.status("reconnecting");
    t.transport.status("connected");
    t.transport.emit(
      "session.sync",
      syncData({ position: 2, question_number: 2, answered_count: 1 }),
    );
    const plays = t.playback.play.mock.calls.length;
    t.transport.emit(
      "interviewer.turn",
      textTurn(2, { question_number: 2, text: "Question 2?" }),
    );
    // Same position, another turn: it is played, not skipped as already heard, and the held answer is
    // not sent to it.
    expect(t.playback.play).toHaveBeenCalledTimes(plays + 1);
    expect(t.view()).toMatchObject({ questionNumber: 2, sending: false });
    t.done.at(-1)?.();
    t.transport.emit("state", { state: "listening", position: 2 });
    expect(
      t.transport.sent.filter(
        (message) =>
          message.type === "answer.text" &&
          message.data.text === "Because of bursts",
      ),
    ).toHaveLength(1);
    expect(t.view().transcript.map((entry) => entry.text)).toEqual([
      "Question 1?",
      "Why a bucket?",
      "Question 2?",
    ]);
  });

  it("completes on session.completed", () => {
    t.toListening(3, 2);
    t.transport.emit("state", { state: "transitioning", position: null });
    t.transport.emit("state", { state: "completed", position: null });
    t.transport.emit("session.completed", { evaluation_status: "pending" });
    expect(t.view()).toMatchObject({
      phase: "COMPLETED",
      evaluationStatus: "pending",
    });
    t.transport.end({ reason: "completed" });
    expect(t.view().phase).toBe("COMPLETED");
  });
});

describe("answers", () => {
  it("refuses answers outside listening, empty or too long", () => {
    expect(t.session.submitText("Early")).toBe(false);
    t.toListening();
    expect(t.session.submitText("   ")).toBe(false);
    expect(t.session.submitText("x".repeat(8001))).toBe(false);
    expect(t.session.submitText("x".repeat(8000))).toBe(true);
    expect(t.session.submitText("Second")).toBe(false);
    expect(sentOf(t.transport.sent, "answer.text")).toHaveLength(1);
  });

  it("sends a recording as chunks that share one id", () => {
    t.toListening();
    expect(
      t.session.submitAudio({
        mimeType: "audio/webm;codecs=opus",
        chunks: ["AAAA", "BBBB"],
        bytes: 6,
      }),
    ).toBe(true);
    expect(sentOf(t.transport.sent, "answer.audio")).toEqual([
      {
        id: "id-2",
        type: "answer.audio",
        data: {
          position: 1,
          chunk: 0,
          final: false,
          mime_type: "audio/webm;codecs=opus",
          mode: "replace",
          base_take: 0,
          audio: "AAAA",
        },
      },
      {
        id: "id-2",
        type: "answer.audio",
        data: { position: 1, chunk: 1, final: true, audio: "BBBB" },
      },
    ]);
  });

  it("shows the Candidate's own transcript in practice and recruitment", () => {
    const recruitment = setup("recruitment");
    recruitment.toListening();
    recruitment.session.submitText("Mine");
    recruitment.transport.emit(
      "answer.accepted",
      { position: 1, answered_count: 1, duplicate: false, transcript: "Mine" },
      "id-2",
    );
    expect(recruitment.view().transcript.at(-1)).toEqual({
      id: "answer-1",
      speaker: "candidate",
      text: "Mine",
    });
    t.toListening();
    t.session.submitText("Mine");
    t.transport.emit(
      "answer.accepted",
      { position: 1, answered_count: 1, duplicate: false, transcript: "Mine" },
      "id-2",
    );
    expect(t.view().transcript.at(-1)).toEqual({
      id: "answer-1",
      speaker: "candidate",
      text: "Mine",
    });
  });

  it("clears the answer with localized-copy codes the Candidate answers again after", () => {
    t.toListening();
    t.session.submitText("Hello");
    t.transport.emit(
      "error",
      { code: "STT_NO_SPEECH", message: "x", retryable: true, fatal: false },
      "id-2",
    );
    t.transport.emit("state", { state: "listening", position: 1 }, "id-2");
    expect(t.view()).toMatchObject({
      issue: "STT_NO_SPEECH",
      sending: false,
      canResend: false,
      phase: "LISTENING",
    });
    expect(sentOf(t.transport.sent, "answer.text")).toHaveLength(1);
    expect(t.session.submitText("Again")).toBe(true);
    expect(t.view().issue).toBeNull();
    expect(sentOf(t.transport.sent, "answer.text").at(-1)?.id).toBe("id-3");
  });

  it("offers to resend with the same id after INTERNAL_ERROR", () => {
    t.toListening();
    t.session.submitText("Hello");
    t.transport.emit(
      "error",
      { code: "INTERNAL_ERROR", message: "x", retryable: true, fatal: false },
      "id-2",
    );
    t.transport.emit("state", { state: "listening", position: 1 }, "id-2");
    expect(t.view()).toMatchObject({ canResend: true, sending: false });
    // No automatic resend.
    expect(sentOf(t.transport.sent, "answer.text")).toHaveLength(1);
    expect(t.session.submitText("Other")).toBe(false);
    t.session.resend();
    const answers = sentOf(t.transport.sent, "answer.text");
    expect(answers).toHaveLength(2);
    expect(answers[1]).toEqual(answers[0]);
    expect(t.view()).toMatchObject({ canResend: false, sending: true });
  });

  it("ignores errors for other commands and fatal errors", () => {
    t.toListening();
    t.session.submitText("Hello");
    t.transport.emit(
      "error",
      { code: "INVALID_STATE", message: "x", retryable: false, fatal: false },
      "someone-else",
    );
    t.transport.emit(
      "error",
      { code: "INTERNAL_ERROR", message: "x", retryable: true, fatal: true },
      "id-2",
    );
    expect(t.view()).toMatchObject({ sending: true, issue: null });
  });

  it("a duplicate ack for the pending answer clears it", () => {
    t.toListening();
    t.session.submitText("Hello");
    t.transport.emit("ack", { duplicate: true }, "id-2");
    expect(t.view().sending).toBe(false);
    expect(t.session.submitText("Next")).toBe(true);
  });
});

describe("reconnect", () => {
  it("stops audio and enters RECONNECTING when the connection drops", () => {
    t.toListening();
    t.playback.stop.mockClear();
    t.transport.status("reconnecting");
    expect(t.view().phase).toBe("RECONNECTING");
    expect(t.playback.stop).toHaveBeenCalled();
  });

  it("reports a re-sent, already played turn with a fresh id and no replay", () => {
    t.toListening();
    t.transport.status("reconnecting");
    t.transport.status("connected");
    expect(t.view().phase).toBe("RECONNECTING");
    t.transport.emit("session.sync", syncData({ resumed: true }));
    expect(t.view().phase).toBe("ASSET_LOADING");
    t.transport.emit("interviewer.turn", textTurn(1));
    expect(t.playback.play).toHaveBeenCalledTimes(1);
    expect(sentOf(t.transport.sent, "turn.played")).toEqual([
      { id: "id-1", type: "turn.played", data: { position: 1 } },
      // The server remembers accepted ids across reconnects; the old id would only be acked.
      { id: "id-2", type: "turn.played", data: { position: 1 } },
    ]);
    expect(t.view().transcript).toHaveLength(1);
  });

  it("replays a turn whose playback was interrupted", () => {
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData());
    t.transport.emit("interviewer.turn", textTurn(1));
    t.transport.status("reconnecting");
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData({ resumed: true }));
    t.transport.emit("interviewer.turn", textTurn(1));
    expect(t.playback.play).toHaveBeenCalledTimes(2);
    expect(t.transport.sent).toEqual([]);
  });

  it("resends an interrupted answer with the same id once the server listens again", () => {
    t.toListening();
    t.session.submitText("Hello");
    t.transport.status("reconnecting");
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData({ resumed: true }));
    t.transport.emit("interviewer.turn", textTurn(1));
    expect(sentOf(t.transport.sent, "answer.text")).toHaveLength(1);
    t.transport.emit("state", { state: "listening", position: 1 });
    const answers = sentOf(t.transport.sent, "answer.text");
    expect(answers).toHaveLength(2);
    expect(answers[1]).toEqual(answers[0]);
  });

  it("drops the pending answer when the sync shows it was stored", () => {
    t.toListening();
    t.session.submitText("Hello");
    t.transport.status("reconnecting");
    t.transport.status("connected");
    t.transport.emit(
      "session.sync",
      syncData({ position: 2, answered_count: 1, resumed: true }),
    );
    expect(t.view()).toMatchObject({
      sending: false,
      position: 2,
      recovery: "accepted",
    });
    t.transport.emit("interviewer.turn", textTurn(2));
    t.done.at(-1)?.();
    t.transport.emit("state", { state: "listening", position: 2 });
    expect(sentOf(t.transport.sent, "answer.text")).toHaveLength(1);
    expect(t.session.submitText("Second")).toBe(true);
  });

  it("uses a restored question on a different stream even after a page reload", () => {
    t.transport.status("connected");
    t.transport.emit(
      "session.sync",
      syncData({
        position: 2,
        question_number: 1,
        answered_count: 1,
        restored_question: true,
      }),
    );
    t.transport.emit(
      "interviewer.turn",
      textTurn(2, { kind: "follow_up", question_number: 1 }),
    );
    expect(t.view()).toMatchObject({
      position: 2,
      answeredCount: 1,
      recovery: "unreceived",
    });
  });

  it("reports an interrupted answer as unreceived when the final sync is past the deadline", () => {
    t.toListening();
    t.session.submitText("Still sending");
    t.transport.status("reconnecting");
    t.transport.status("connected");
    t.transport.emit(
      "session.sync",
      syncData({
        state: "completed",
        position: null,
        question_number: null,
        answered_count: 0,
      }),
    );
    t.transport.emit("session.completed", {
      evaluation_status: "pending",
      end_reason: "timed_out",
    });
    expect(t.view()).toMatchObject({
      phase: "COMPLETED",
      completionSource: "sync",
      recovery: "unreceived",
      sending: false,
      endReason: "timed_out",
    });
    expect(sentOf(t.transport.sent, "answer.text")).toHaveLength(1);
  });

  it("holds an answer given while reconnecting and sends it when listening", () => {
    t.toListening();
    t.transport.status("reconnecting");
    expect(t.session.submitText("Held")).toBe(true);
    expect(sentOf(t.transport.sent, "answer.text")).toEqual([]);
    expect(t.view().sending).toBe(true);
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData({ resumed: true }));
    t.transport.emit("interviewer.turn", textTurn(1));
    t.transport.emit("state", { state: "listening", position: 1 });
    expect(sentOf(t.transport.sent, "answer.text")).toEqual([
      {
        id: "id-2",
        type: "answer.text",
        data: { position: 1, text: "Held" },
      },
    ]);
  });
});

describe("ends", () => {
  it.each([
    ["superseded", "TERMINATED_EARLY"],
    ["not-eligible", "TERMINATED_EARLY"],
    ["protocol", "FATAL_ERROR"],
    ["denied", "FATAL_ERROR"],
    ["not-found", "FATAL_ERROR"],
    ["gave-up", "FATAL_ERROR"],
  ] as const)("%s → %s", (reason, phase) => {
    t.toListening();
    t.playback.stop.mockClear();
    t.transport.end({ reason });
    expect(t.view()).toMatchObject({ phase, end: { reason } });
    expect(t.playback.stop).toHaveBeenCalled();
  });

  it("retry() reconnects after a takeover; never after completion", () => {
    t.toListening();
    t.transport.end({ reason: "superseded" });
    t.session.retry();
    expect(t.view()).toMatchObject({ phase: "CONNECTING", end: null });
    expect(t.transport.connect).toHaveBeenCalledTimes(2);
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData({ resumed: true }));
    expect(t.view().phase).toBe("ASSET_LOADING");

    const done = setup();
    done.transport.end({ reason: "completed" });
    done.session.retry();
    expect(done.transport.connect).toHaveBeenCalledTimes(1);
    expect(done.view().phase).toBe("COMPLETED");
  });

  it("stop() disconnects, silences and stops listening", () => {
    t.toListening();
    t.session.stop();
    expect(t.transport.disconnect).toHaveBeenCalledTimes(1);
    expect(t.playback.stop).toHaveBeenCalled();
    expect(t.view().phase).toBe("IDLE");
    t.transport.emit("state", { state: "processing", position: 1 });
    expect(t.view().phase).toBe("IDLE");
  });
});

describe("leave", () => {
  it("submits immediately, then shows the end and disconnects", async () => {
    t.toListening(3, 2);
    const left = t.session.leave();
    expect(t.view().leaving).toBe("submitting");
    expect(t.playback.stop).toHaveBeenCalled();
    // While submitting nothing new plays or goes out.
    t.transport.emit("interviewer.turn", textTurn(4));
    expect(t.playback.play).toHaveBeenCalledTimes(1);
    expect(t.session.submitText("late")).toBe(false);
    await expect(left).resolves.toBe(true);
    expect(t.endSession).toHaveBeenCalledTimes(1);
    expect(t.view()).toMatchObject({
      phase: "COMPLETED",
      completionSource: "leave",
      leaving: "idle",
      end: { reason: "completed" },
      evaluationStatus: "pending",
    });
    expect(t.transport.disconnect).toHaveBeenCalledTimes(1);
    expect(sentOf(t.transport.sent, "answer.text")).toEqual([]);
  });

  it("ignores a double click and a leave after the end", async () => {
    t.toListening();
    const first = t.session.leave();
    const second = t.session.leave();
    await expect(second).resolves.toBe(false);
    await first;
    await expect(t.session.leave()).resolves.toBe(false);
    expect(t.endSession).toHaveBeenCalledTimes(1);
  });

  it("drops an answer still in flight", async () => {
    t.toListening();
    expect(t.session.submitText("half an answer")).toBe(true);
    await t.session.leave();
    t.transport.emit("state", { state: "listening", position: 1 });
    expect(sentOf(t.transport.sent, "answer.text")).toHaveLength(1);
    expect(t.view().sending).toBe(false);
  });

  it("lets the Candidate try again when the request failed", async () => {
    t.toListening();
    t.endSession.mockRejectedValueOnce(new Error("offline"));
    await expect(t.session.leave()).resolves.toBe(false);
    expect(t.view()).toMatchObject({ leaving: "failed", phase: "LISTENING" });
    expect(t.transport.disconnect).not.toHaveBeenCalled();
    expect(t.session.submitText("still here")).toBe(true);
  });

  it("ends the room when the recruitment window closed meanwhile", async () => {
    t.toListening();
    t.endSession.mockRejectedValueOnce(
      new AxiosError("conflict", "409", undefined, undefined, {
        status: 409,
        statusText: "Conflict",
        headers: {},
        config: { headers: new AxiosHeaders() },
        data: {
          success: false,
          error: { code: "APPLICATION_NOT_ELIGIBLE", message: "closed" },
        },
      }),
    );
    await expect(t.session.leave()).resolves.toBe(false);
    expect(t.view()).toMatchObject({
      phase: "TERMINATED_EARLY",
      end: { reason: "not-eligible" },
      leaving: "idle",
    });
  });

  it("works while reconnecting", async () => {
    t.toListening();
    t.transport.status("reconnecting");
    expect(t.view().phase).toBe("RECONNECTING");
    await expect(t.session.leave()).resolves.toBe(true);
    expect(t.view().phase).toBe("COMPLETED");
  });

  // The camera gate and the 3D intro keep the room from starting the session, and the Candidate can still
  // leave from there. The server ends the session, so the room must show the end, not stay on "Submitting".
  it("shows the end when the Candidate leaves before the session started", async () => {
    const { typed, transport } = fakeTransport();
    const endSession = vi.fn(async () => ({
      id: "00000000-0000-4000-8000-000000000001",
      completed_at: "2026-11-03T10:00:00Z",
      end_reason: "left" as const,
      evaluation_status: "pending" as const,
    }));
    const session = createInterviewSession({
      transport: typed,
      playback: { play: vi.fn(), stop: vi.fn() },
      endSession,
    });
    await expect(session.leave()).resolves.toBe(true);
    expect(endSession).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot()).toMatchObject({
      phase: "COMPLETED",
      leaving: "idle",
      end: { reason: "completed" },
    });
    expect(transport.connect).not.toHaveBeenCalled();
  });

  it("ignores the end of a leave once the room was torn down", async () => {
    t.toListening();
    const left = t.session.leave();
    t.session.stop();
    await expect(left).resolves.toBe(false);
    expect(t.view().phase).not.toBe("COMPLETED");
  });

  it("follows a server-side end that arrives on the socket first", async () => {
    t.toListening();
    const left = t.session.leave();
    t.transport.emit("session.completed", { evaluation_status: "pending" });
    expect(t.view().phase).toBe("COMPLETED");
    await expect(left).resolves.toBe(true);
    expect(t.view().phase).toBe("COMPLETED");
  });
});

describe("opening greeting", () => {
  const greetingTurn = () =>
    textTurn(0, {
      kind: "greeting",
      question_number: 0,
      text: "Hi, I'm Minh. Whenever you're ready, let me know and we'll begin.",
    });
  function toGreeting() {
    t.transport.status("connected");
    t.transport.emit(
      "session.sync",
      syncData({ position: 0, question_number: 0 }),
    );
    t.transport.emit("interviewer.turn", greetingTurn());
  }

  it("plays the greeting, takes no answer and sends ready", () => {
    toGreeting();
    expect(t.view()).toMatchObject({
      phase: "INTERVIEWER_SPEAKING",
      position: 0,
      questionNumber: 0,
    });
    expect(t.view().transcript).toEqual([
      {
        id: "question-0:greeting:0",
        speaker: "interviewer",
        text: "Hi, I'm Minh. Whenever you're ready, let me know and we'll begin.",
      },
    ]);
    t.done[0]();
    t.transport.emit("state", { state: "listening", position: 0 });
    expect(t.view().phase).toBe("LISTENING");
    expect(t.session.submitText("hello")).toBe(false);
    expect(sentOf(t.transport.sent, "answer.text")).toEqual([]);

    expect(t.session.ready()).toBe(true);
    expect(sentOf(t.transport.sent, "ready")).toEqual([
      { id: "id-2", type: "ready", data: {} },
    ]);
    t.transport.emit(
      "state",
      { state: "transitioning", position: null },
      "id-2",
    );
    t.transport.emit("state", { state: "interviewer_speaking", position: 1 });
    t.transport.emit("interviewer.turn", textTurn(1));
    expect(t.view()).toMatchObject({
      phase: "INTERVIEWER_SPEAKING",
      position: 1,
      questionNumber: 1,
    });
    expect(t.session.ready()).toBe(false);
  });

  it("skips the greeting while it plays", () => {
    toGreeting();
    expect(t.session.ready()).toBe(true);
    t.transport.emit(
      "state",
      { state: "transitioning", position: null },
      "id-1",
    );
    expect(t.playback.stop).toHaveBeenCalled();
    expect(t.view().phase).toBe("TRANSITIONING");
  });

  it("sends no ready for a core question", () => {
    t.toListening(1);
    expect(t.session.ready()).toBe(false);
    expect(sentOf(t.transport.sent, "ready")).toEqual([]);
  });
});

describe("repeat and stop", () => {
  const audible = {
    audio_status: "ready" as const,
    audio: { mime_type: "audio/wav", data: "AAAA" },
  };
  const lead = "Of course, let me repeat that. Question 1?";
  const repeatTurn = () => textTurn(1, { ...audible, text: lead });
  const played = () => sentOf(t.transport.sent, "turn.played");
  /** On question 1 with its audio still playing. */
  function speaking() {
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData());
    t.transport.emit("interviewer.turn", textTurn(1, audible));
  }

  it("asks the server, plays its turn and keeps the question's caption", () => {
    t.toListening(1);
    expect(t.session.repeatQuestion()).toBe(true);
    expect(sentOf(t.transport.sent, "repeat")).toEqual([
      { id: "id-2", type: "repeat", data: { position: 1 } },
    ]);
    expect(t.view().repeat).toBe("requested");
    expect(t.session.repeatQuestion()).toBe(false);
    t.transport.emit("interviewer.repeat", repeatTurn(), "id-2");
    expect(t.view().repeat).toBe("playing");
    expect(t.playback.play).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: lead }),
      expect.any(Function),
    );
    expect(t.view().turn?.text).toBe("Question 1?");
    expect(t.view().transcript).toHaveLength(1);
    t.done.at(-1)?.();
    expect(t.view()).toMatchObject({ repeat: "idle", phase: "LISTENING" });
    expect(played()).toHaveLength(1);
  });

  it("replays the turn's own audio when the repeat has none, then reports it played", () => {
    speaking();
    t.session.repeatQuestion();
    expect(t.playback.stop).toHaveBeenCalled();
    t.transport.emit("interviewer.repeat", textTurn(1, { text: lead }), "id-1");
    expect(t.playback.play).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: "Question 1?" }),
      expect.any(Function),
    );
    t.done.at(-1)?.();
    expect(played()).toHaveLength(1);
  });

  it("still plays a repeat asked as the first play ended", () => {
    speaking();
    t.done[0]();
    t.session.repeatQuestion();
    t.transport.emit("state", { state: "listening", position: 1 });
    expect(t.view().repeat).toBe("requested");
    t.transport.emit("interviewer.repeat", repeatTurn(), "id-2");
    expect(t.view().repeat).toBe("playing");
  });

  it("counts a stopped first play as played", () => {
    speaking();
    t.session.stopSpeaking();
    expect(t.playback.stop).toHaveBeenCalled();
    expect(played()).toEqual([
      { id: "id-1", type: "turn.played", data: { position: 1 } },
    ]);
  });

  it("never plays a repeat that arrives after Stop", () => {
    t.toListening(1);
    t.session.repeatQuestion();
    t.session.stopSpeaking();
    const plays = t.playback.play.mock.calls.length;
    t.transport.emit("interviewer.repeat", repeatTurn(), "id-2");
    expect(t.playback.play).toHaveBeenCalledTimes(plays);
    expect(t.view().repeat).toBe("idle");
  });

  it("drops a repeat the connection lost and asks for none while offline", () => {
    t.toListening(1);
    t.session.repeatQuestion();
    t.transport.status("disconnected");
    expect(t.view().repeat).toBe("idle");
    expect(t.session.repeatQuestion()).toBe(false);
  });

  it("stops the repeat when the answer is sent", () => {
    t.toListening(1);
    t.session.repeatQuestion();
    t.transport.emit("interviewer.repeat", repeatTurn(), "id-2");
    t.playback.stop.mockClear();
    expect(t.session.submitText("done")).toBe(true);
    expect(t.playback.stop).toHaveBeenCalled();
    expect(t.view().repeat).toBe("idle");
    expect(sentOf(t.transport.sent, "answer.text")).toHaveLength(1);
  });

  it("goes back to idle when the server refuses", () => {
    t.toListening(1);
    t.session.repeatQuestion();
    t.transport.emit(
      "error",
      { code: "INVALID_STATE", message: "x", retryable: false, fatal: false },
      "id-2",
    );
    expect(t.view().repeat).toBe("idle");
  });

  it("does not repeat the greeting", () => {
    t.transport.status("connected");
    t.transport.emit(
      "session.sync",
      syncData({ position: 0, question_number: 0 }),
    );
    t.transport.emit(
      "interviewer.turn",
      textTurn(0, { kind: "greeting", question_number: 0 }),
    );
    expect(t.session.repeatQuestion()).toBe(false);
  });
});

describe("answer drafts", () => {
  const recording = {
    mimeType: "audio/webm",
    chunks: ["AAAA"],
    bytes: 3,
  };
  const draftData = (patch: Record<string, unknown> = {}) => ({
    position: 1,
    transcript: "I build APIs.",
    take: 1,
    duration_ms: 4000,
    ...patch,
  });
  /** Listening at question 1 with a recording sent (command id-2) and its draft back. */
  function reviewing() {
    t.toListening();
    t.session.submitAudio(recording);
    t.transport.emit("state", { state: "processing", position: 1 });
    t.transport.emit("answer.draft", draftData(), "id-2");
    t.transport.emit("state", { state: "listening", position: 1 });
  }

  it("says the newer input was not received when the saved draft answered the question", () => {
    reviewing();
    t.transport.status("reconnecting");
    expect(t.session.submitText("A corrected answer")).toBe(true);
    t.transport.status("connected");
    t.transport.emit(
      "session.sync",
      syncData({
        state: "completed",
        position: null,
        question_number: null,
        answered_count: 1,
      }),
    );
    t.transport.emit("session.completed", {
      evaluation_status: "pending",
      end_reason: "timed_out",
    });
    expect(t.view()).toMatchObject({
      recovery: "latestLost",
      sending: false,
      endReason: "timed_out",
    });
    expect(sentOf(t.transport.sent, "answer.text")).toHaveLength(0);
  });

  it("holds the draft for review without adding it to the transcript", () => {
    reviewing();
    expect(t.view().draft).toEqual({
      position: 1,
      transcript: "I build APIs.",
      take: 1,
      durationMs: 4000,
      lowConfidence: false,
    });
    expect(t.view().sending).toBe(false);
    expect(t.view().phase).toBe("LISTENING");
    expect(
      t.view().transcript.filter((entry) => entry.speaker === "candidate"),
    ).toEqual([]);
  });

  it("reads the backend hint and clears it when the next take omits it", () => {
    reviewing();
    t.transport.emit("answer.draft", draftData({ low_confidence: true }));
    expect(t.view().draft?.lowConfidence).toBe(true);
    t.transport.emit("answer.draft", draftData({ take: 2 }));
    expect(t.view().draft?.lowConfidence).toBe(false);
  });

  it("confirms the reviewed take and then shows the answer", () => {
    reviewing();
    expect(t.session.confirmDraft()).toBe(true);
    expect(sentOf(t.transport.sent, "answer.confirm")).toEqual([
      {
        id: "id-3",
        type: "answer.confirm",
        data: { position: 1, take: 1 },
      },
    ]);
    expect(t.session.confirmDraft()).toBe(false);
    t.transport.emit(
      "answer.accepted",
      {
        position: 1,
        answered_count: 1,
        duplicate: false,
        transcript: "I build APIs.",
      },
      "id-3",
    );
    expect(t.view().draft).toBeNull();
    expect(t.view().sending).toBe(false);
    expect(t.view().transcript.at(-1)).toMatchObject({
      speaker: "candidate",
      text: "I build APIs.",
    });
  });

  it("records again or adds on top of the draft's take", () => {
    reviewing();
    expect(t.session.submitAudio(recording, "append")).toBe(true);
    expect(sentOf(t.transport.sent, "answer.audio").at(-1)).toMatchObject({
      data: { mode: "append", base_take: 1 },
    });
  });

  it("keeps the draft through a disconnect and takes it again after the turn", () => {
    reviewing();
    t.transport.status("disconnected");
    expect(t.view().draft?.take).toBe(1);
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData({ position: 1 }));
    t.transport.emit("interviewer.turn", textTurn(1));
    expect(t.view().draft).toBeNull();
    t.transport.emit("answer.draft", draftData({ take: 2 }));
    expect(t.view().draft?.take).toBe(2);
  });

  it("shows a durable draft from a lost upload without sending the recording again", () => {
    t.toListening();
    t.session.submitAudio(recording);
    t.transport.status("reconnecting");
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData({ restored_question: true }));
    t.transport.emit("interviewer.turn", textTurn(1));
    t.transport.emit("answer.draft", draftData());
    t.transport.emit("state", { state: "listening", position: 1 });
    expect(t.view()).toMatchObject({
      recovery: "draft",
      sending: false,
      draft: { take: 1 },
    });
    expect(sentOf(t.transport.sent, "answer.audio")).toHaveLength(1);
  });

  it("asks for review when the recovered draft differs from the pending confirmation", () => {
    reviewing();
    t.session.confirmDraft();
    t.transport.status("reconnecting");
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData({ restored_question: true }));
    t.transport.emit("interviewer.turn", textTurn(1));
    t.transport.emit(
      "answer.draft",
      draftData({ transcript: "A different transcript" }),
    );
    t.transport.emit("state", { state: "listening", position: 1 });
    expect(t.view()).toMatchObject({
      recovery: "draft",
      issue: "DRAFT_OUT_OF_DATE",
      sending: false,
    });
    expect(sentOf(t.transport.sent, "answer.confirm")).toHaveLength(1);
  });

  it("reports DRAFT_OUT_OF_DATE and lets the Candidate act again", () => {
    reviewing();
    t.session.submitAudio(recording);
    t.transport.emit(
      "error",
      {
        code: "DRAFT_OUT_OF_DATE",
        message: "x",
        retryable: false,
        fatal: false,
      },
      "id-3",
    );
    expect(t.view().sending).toBe(false);
    expect(t.view().issue).toBe("DRAFT_OUT_OF_DATE");
    expect(t.view().draft?.take).toBe(1);
  });

  it("can send a failed confirm again", () => {
    reviewing();
    t.session.confirmDraft();
    t.transport.emit(
      "error",
      { code: "INTERNAL_ERROR", message: "x", retryable: true, fatal: false },
      "id-3",
    );
    expect(t.view().canResend).toBe(true);
    t.session.resend();
    expect(sentOf(t.transport.sent, "answer.confirm")).toHaveLength(2);
  });

  it("keeps the draft when leaving fails and drops it once the session ended", async () => {
    reviewing();
    t.endSession.mockRejectedValueOnce(new Error("offline"));
    await expect(t.session.leave()).resolves.toBe(false);
    expect(t.view().draft?.take).toBe(1);
    await expect(t.session.leave()).resolves.toBe(true);
    expect(t.view().draft).toBeNull();
  });

  it("has nothing to confirm without a draft", () => {
    t.toListening();
    expect(t.session.confirmDraft()).toBe(false);
    t.session.submitAudio(recording);
    expect(t.session.confirmDraft()).toBe(false);
  });
});

describe("skipping a question", () => {
  it("sends one answer.skip and settles on its acknowledgement", () => {
    t.toListening();
    expect(t.session.skipQuestion()).toBe(true);
    expect(t.session.skipQuestion()).toBe(false);
    expect(sentOf(t.transport.sent, "answer.skip")).toEqual([
      { id: "id-2", type: "answer.skip", data: { position: 1 } },
    ]);
    expect(t.view().sending).toBe(true);
    t.transport.emit(
      "answer.accepted",
      { position: 1, answered_count: 1, duplicate: false, skipped: true },
      "id-2",
    );
    expect(t.view()).toMatchObject({ sending: false, answeredCount: 1 });
    expect(t.view().transcript.map((entry) => entry.id)).toEqual([
      "question-1:core:1",
    ]);
  });

  it("holds a skip through a dropped connection and sends it when listening again", () => {
    t.toListening();
    t.transport.status("connecting");
    expect(t.session.skipQuestion()).toBe(true);
    expect(sentOf(t.transport.sent, "answer.skip")).toEqual([]);
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData({ answered_count: 0 }));
    t.transport.emit("interviewer.turn", textTurn(1));
    t.transport.emit("state", { state: "listening", position: 1 });
    expect(sentOf(t.transport.sent, "answer.skip")).toHaveLength(1);
  });

  it("is refused while the interviewer speaks", () => {
    t.transport.status("connected");
    t.transport.emit("session.sync", syncData());
    t.transport.emit("interviewer.turn", textTurn(1));
    expect(t.session.skipQuestion()).toBe(false);
  });
});

describe("silence nudge", () => {
  const audible = {
    audio_status: "ready" as const,
    audio: { mime_type: "audio/wav", data: "AAAA" },
  };
  const line = "Take your time. Start whenever you're ready.";
  const nudgeTurn = (extra: Record<string, unknown> = {}) => ({
    ...textTurn(1, { ...audible, text: line }),
    attempt: 1,
    ...extra,
  });
  const nudges = () => sentOf(t.transport.sent, "nudge");
  /** The id of the nudge that is out. */
  const nudgeId = () => String((nudges().at(-1) as { id: string }).id);
  const answerNudge = (extra?: Record<string, unknown>) =>
    t.transport.emit("interviewer.nudge", nudgeTurn(extra), nudgeId());

  it("discards recovered device replies and keeps silence attempts independent", () => {
    t.toListening(1);
    expect(t.session.nudge("mic-lost")).toBe(true);
    t.session.cancelNudge();
    answerNudge();
    expect(t.view().deviceLine).toBeUndefined();
    expect(t.session.nudge("camera-lost")).toBe(true);
    answerNudge({ attempt: 3, text: "Please check your camera." });
    expect(t.view().deviceLine).toBe("Please check your camera.");
    expect(t.view().nudgeLine).toBeNull();
    t.session.stopSpeaking();
    expect(t.session.nudge()).toBe(true);
  });

  it("limits device requests across questions without exhausting silence prompts", () => {
    t.toListening(1);
    for (const reason of ["mic-off", "mic-lost", "camera-lost"] as const) {
      expect(t.session.nudge(reason)).toBe(true);
      answerNudge();
      t.session.stopSpeaking();
    }
    t.toListening(2);
    expect(t.session.nudge("mic-off")).toBe(false);
    expect(t.session.nudge()).toBe(true);
  });

  it("asks once while listening", () => {
    expect(t.session.nudge()).toBe(false);
    t.toListening(1);
    expect(t.session.nudge()).toBe(true);
    expect(nudges()).toEqual([
      { id: nudgeId(), type: "nudge", data: { position: 1 } },
    ]);
    expect(t.view().nudge).toBe("requested");
    expect(t.session.nudge()).toBe(false);
  });

  it("is not asked over a draft, a repeat or an answer on its way", () => {
    t.toListening(1);
    t.session.repeatQuestion();
    expect(t.session.nudge()).toBe(false);
    t.session.stopSpeaking();
    t.session.submitText("mine");
    expect(t.session.nudge()).toBe(false);
  });

  it("is not asked once there is a draft", () => {
    t.toListening(1);
    t.transport.emit("answer.draft", {
      position: 1,
      transcript: "so far",
      take: 1,
      retakes_left: 2,
      duration_ms: 900,
    });
    expect(t.session.nudge()).toBe(false);
  });

  it("plays the line without touching the question, transcript or turn report", () => {
    t.toListening(1);
    t.session.nudge();
    const reported = sentOf(t.transport.sent, "turn.played").length;
    answerNudge();
    expect(t.view().nudge).toBe("playing");
    expect(t.view().nudgeLine).toEqual({
      position: 1,
      attempt: 1,
      text: line,
    });
    expect(t.playback.play).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: line }),
      expect.any(Function),
    );
    expect(t.view().turn?.text).toBe("Question 1?");
    expect(t.view().transcript).toHaveLength(1);
    t.done.at(-1)?.();
    expect(t.view().nudge).toBe("idle");
    expect(sentOf(t.transport.sent, "turn.played")).toHaveLength(reported);
  });

  it("only shows a line that has no speech", () => {
    t.toListening(1);
    t.session.nudge();
    const played = t.playback.play.mock.calls.length;
    answerNudge({ audio_status: "unavailable", audio: null });
    expect(t.view().nudge).toBe("idle");
    expect(t.view().nudgeLine?.text).toBe(line);
    expect(t.playback.play).toHaveBeenCalledTimes(played);
  });

  it("drops a nudge cancelled before it arrives", () => {
    t.toListening(1);
    t.session.nudge();
    const id = nudgeId();
    t.session.cancelNudge();
    const played = t.playback.play.mock.calls.length;
    t.transport.emit("interviewer.nudge", nudgeTurn(), id);
    expect(t.view().nudge).toBe("idle");
    expect(t.view().nudgeLine).toBeNull();
    expect(t.playback.play).toHaveBeenCalledTimes(played);
  });

  it.each([
    ["answering", () => t.session.submitText("mine")],
    ["repeating", () => t.session.repeatQuestion()],
    ["Stop", () => t.session.stopSpeaking()],
    ["a dropped socket", () => t.transport.status("reconnecting")],
    ["a new turn", () => t.transport.emit("interviewer.turn", textTurn(2))],
  ])("is silenced by %s", (_, act) => {
    t.toListening(1);
    t.session.nudge();
    answerNudge();
    t.playback.stop.mockClear();
    t.playback.play.mockClear();
    act();
    expect(t.view().nudge).toBe("idle");
    // Stopped outright, or replaced by the next line.
    expect(
      t.playback.stop.mock.calls.length + t.playback.play.mock.calls.length,
    ).toBeGreaterThan(0);
  });

  it("stays quiet after a refusal, without an error for the Candidate", () => {
    t.toListening(1);
    t.session.nudge();
    t.transport.emit(
      "error",
      {
        code: "INVALID_STATE",
        message: "no",
        retryable: false,
        fatal: false,
      },
      nudgeId(),
    );
    expect(t.view().nudge).toBe("idle");
    expect(t.view().issue).toBeNull();
    expect(t.session.nudge()).toBe(false);
  });

  it("stops after the third", () => {
    t.toListening(1);
    t.session.nudge();
    answerNudge({ attempt: 3 });
    t.done.at(-1)?.();
    expect(t.session.nudge()).toBe(false);
  });
});

describe("closing line (KAN-415)", () => {
  /** The server's end after a last answer: transitioning, the closing turn, completed, the close. */
  function endWithClosing() {
    t.toListening(1);
    t.transport.emit("state", { state: "transitioning", position: null });
    t.transport.emit(
      "interviewer.turn",
      textTurn(2, {
        kind: "closing",
        question_number: 0,
        question_count: 1,
        text: "That was my last question. Thank you for your time today.",
      }),
    );
  }
  const completeTheSession = () => {
    t.transport.emit("state", { state: "completed", position: null });
    t.transport.emit("session.completed", {
      evaluation_status: "pending",
      end_reason: "completed",
    });
    t.transport.end({ reason: "completed" });
  };

  it("plays through the end of the session and sends no turn.played for it", () => {
    endWithClosing();
    expect(t.view().closing).toBe("playing");
    expect(t.view().turn?.kind).toBe("closing");
    expect(t.view().transcript.at(-1)?.text).toContain("last question");
    const stops = t.playback.stop.mock.calls.length;
    completeTheSession();
    expect(t.view()).toMatchObject({
      phase: "COMPLETED",
      endReason: "completed",
      closing: "playing",
    });
    expect(t.playback.stop.mock.calls.length).toBe(stops);
    t.done.at(-1)?.();
    expect(t.view().closing).toBe("done");
    expect(sentOf(t.transport.sent, "turn.played")).toHaveLength(1); // the question's own, never the closing's
  });

  it("skipping stops it and releases the room", () => {
    endWithClosing();
    completeTheSession();
    const stops = t.playback.stop.mock.calls.length;
    t.session.skipClosing();
    expect(t.playback.stop.mock.calls.length).toBe(stops + 1);
    expect(t.view().closing).toBe("done");
  });

  it("a session with no closing keeps closing null and stops playback as before", () => {
    t.toListening(1);
    t.transport.emit("state", { state: "completed", position: null });
    t.transport.emit("session.completed", { evaluation_status: "pending" });
    expect(t.view().closing).toBeNull();
  });

  it("holds the report for at most the cap", () => {
    vi.useFakeTimers();
    try {
      endWithClosing();
      completeTheSession();
      expect(t.view().closing).toBe("playing");
      vi.advanceTimersByTime(CLOSING_CAP_MS - 1);
      expect(t.view().closing).toBe("playing");
      vi.advanceTimersByTime(1);
      expect(t.view().closing).toBe("done");
      expect(t.playback.stop).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("silencing the interviewer ends it too", () => {
    endWithClosing();
    t.session.stopSpeaking();
    expect(t.view().closing).toBe("done");
  });
});

describe("reverse questions (KAN-416)", () => {
  const reverseTurn = (position: number, final = false) =>
    textTurn(position, {
      kind: "reverse",
      question_number: 0,
      text: "Before we finish, do you have any questions for me?",
      reverse: { index: 1, limit: 2, final },
    });

  function toReverse() {
    t.transport.status("connected");
    t.transport.emit(
      "session.sync",
      syncData({ answered_count: 1, position: 2 }),
    );
    t.transport.emit("interviewer.turn", reverseTurn(2));
    t.done.at(-1)?.();
    t.transport.emit("state", { state: "listening", position: 2 });
  }

  it("ends the phase with reverse.done and never skips a reverse question", () => {
    toReverse();
    expect(t.view().turn?.kind).toBe("reverse");
    expect(t.session.skipQuestion()).toBe(false);
    expect(t.session.clarifyQuestion()).toBe(false);
    expect(t.session.finishReverse()).toBe(true);
    expect(sentOf(t.transport.sent, "reverse.done")).toEqual([
      { id: expect.any(String), type: "reverse.done", data: { position: 2 } },
    ]);
  });

  it("has nothing to finish outside the reverse phase", () => {
    t.toListening();
    expect(t.session.finishReverse()).toBe(false);
    expect(sentOf(t.transport.sent, "reverse.done")).toEqual([]);
  });

  it("accepts a reverse question without counting it as an answer", () => {
    toReverse();
    expect(t.session.submitText("What does the team do?")).toBe(true);
    const sent = sentOf(t.transport.sent, "answer.text").at(-1)!;
    t.transport.emit(
      "answer.accepted",
      {
        position: 2,
        answered_count: 1,
        duplicate: false,
        transcript: "What does the team do?",
        reverse: true,
      },
      sent.id,
    );
    expect(t.view()).toMatchObject({ sending: false, answeredCount: 1 });
  });
});
