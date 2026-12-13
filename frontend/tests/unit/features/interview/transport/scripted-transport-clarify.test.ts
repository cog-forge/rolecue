import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ServerMessage } from "@/features/interview/transport/protocol";
import { createScriptedTransport } from "@/features/interview/transport/scripted-transport";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("answers clarify with an explanation of the open question", async () => {
  const transport = createScriptedTransport({
    sessionId: "aaaaaaaa-aaaa-4aaa-8aaa-000000000414",
    delayMs: 10,
  });
  const messages: ServerMessage[] = [];
  transport.subscribe((message) => messages.push(message));
  void transport.connect();
  await vi.advanceTimersByTimeAsync(10);
  transport.send({ id: "c1", type: "clarify", data: { position: 1 } });
  await vi.advanceTimersByTimeAsync(10);
  const reply = messages.at(-1);
  expect(reply?.type).toBe("interviewer.clarify");
  expect(reply?.reply_to).toBe("c1");
  expect(
    reply?.type === "interviewer.clarify" && reply.data.mode,
  ).toBe("rephrased");
});
