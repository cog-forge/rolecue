import { describe, expect, it, vi } from "vitest";
import { createInterviewSession } from "@/features/interview/session/interview-session";
import type { InterviewTransport } from "@/features/interview/transport/interview-transport";
import {
  parseServerMessage,
  type ClientMessage,
  type ServerMessage,
} from "@/features/interview/transport/protocol";
import { serverMessage, syncData, textTurn } from "../transport/fake-socket";

// docs/interview-ws-protocol.md §3.2: the deadline comes from the server and is shown in the browser's
// clock corrected by server_time; session.completed says the interview timed out.

function setup(clock: { now: number }) {
  const listeners = new Set<(message: ServerMessage) => void>();
  let seq = 0;
  const transport: InterviewTransport<ServerMessage, ClientMessage> = {
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(),
    send: () => true,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeStatus: () => () => {},
    subscribeEnd: () => () => {},
  };
  const emit = (type: string, data: unknown) => {
    const parsed = parseServerMessage(serverMessage(type, data, ++seq));
    if (!parsed.success) throw new Error(parsed.error);
    listeners.forEach((listener) => listener(parsed.message));
  };
  const session = createInterviewSession({
    transport,
    playback: { play: vi.fn(), stop: vi.fn() },
    endSession: vi.fn(),
    now: () => clock.now,
  });
  session.start();
  return { session, emit, view: () => session.getSnapshot() };
}

describe("interview time limit", () => {
  it("has no limit and no deadline in practice or on an older server", () => {
    const t = setup({ now: Date.parse("2026-12-07T10:00:00Z") });
    t.emit("session.sync", syncData());
    t.emit("interviewer.turn", textTurn(1));
    expect(t.view().timeLimitSeconds).toBeNull();
    expect(t.view().deadlineAt).toBeNull();
  });

  it("learns the deadline from the first question, in the browser clock", () => {
    // The browser clock runs 30 seconds behind the server.
    const clock = { now: Date.parse("2026-12-07T09:59:30Z") };
    const t = setup(clock);
    t.emit(
      "session.sync",
      syncData({
        session_type: "recruitment",
        server_time: "2026-12-07T10:00:00Z",
        time_limit_seconds: 60,
        deadline: null,
        position: 0,
        question_number: 0,
      }),
    );
    expect(t.view().timeLimitSeconds).toBe(60);
    expect(t.view().deadlineAt).toBeNull();
    t.emit(
      "interviewer.turn",
      textTurn(1, { deadline: "2026-12-07T10:01:00Z" }),
    );
    expect(t.view().deadlineAt).toBe(Date.parse("2026-12-07T10:00:30Z"));
    // A later turn without a deadline keeps the one known.
    t.emit("interviewer.turn", textTurn(2));
    expect(t.view().deadlineAt).toBe(Date.parse("2026-12-07T10:00:30Z"));
  });

  it("records a timed_out end from session.completed", () => {
    const t = setup({ now: Date.parse("2026-12-07T10:00:00Z") });
    t.emit("session.sync", syncData({ session_type: "recruitment" }));
    t.emit("session.completed", {
      evaluation_status: "pending",
      end_reason: "timed_out",
    });
    expect(t.view().phase).toBe("COMPLETED");
    expect(t.view().endReason).toBe("timed_out");
  });

  it("reads an unknown end reason or deadline as none instead of rejecting the frame", () => {
    expect(
      parseServerMessage(
        serverMessage(
          "session.completed",
          { evaluation_status: "pending", end_reason: "paused" },
          1,
        ),
      ),
    ).toMatchObject({ success: true, message: { data: { end_reason: null } } });
    expect(
      parseServerMessage(
        serverMessage("session.completed", { evaluation_status: "pending" }, 2),
      ),
    ).toMatchObject({ success: true });
    expect(
      parseServerMessage(
        serverMessage(
          "session.sync",
          syncData({ time_limit_seconds: -5, deadline: null }),
          3,
        ),
      ),
    ).toMatchObject({
      success: true,
      message: { data: { time_limit_seconds: null } },
    });
  });
});
