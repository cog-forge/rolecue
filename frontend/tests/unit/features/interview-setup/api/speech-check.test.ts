import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkSpeech } from "@/features/interview-setup/api/speech-check";

const mocks = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { post: mocks.post } }));

beforeEach(() => mocks.post.mockReset());

function reply(data: unknown) {
  mocks.post.mockResolvedValue({ data: { success: true, data } });
}

describe("checkSpeech", () => {
  it("posts the recording as it is, with its own type, and can be aborted", async () => {
    reply({ status: "ok", text: "hello" });
    const audio = new Blob(["audio"], { type: "audio/webm;codecs=opus" });
    const controller = new AbortController();
    await checkSpeech(audio, controller.signal);
    expect(mocks.post).toHaveBeenCalledWith("/interviews/speech-check", audio, {
      headers: { "Content-Type": "audio/webm;codecs=opus" },
      signal: controller.signal,
    });
  });

  it("returns the words heard", async () => {
    reply({ status: "ok", text: "hello there" });
    await expect(
      checkSpeech(new Blob(["a"], { type: "audio/webm" })),
    ).resolves.toEqual({ status: "ok", text: "hello there" });
  });

  it.each(["no_speech", "unavailable"] as const)(
    "returns %s",
    async (status) => {
      reply({ status });
      await expect(
        checkSpeech(new Blob(["a"], { type: "audio/webm" })),
      ).resolves.toEqual({ status });
    },
  );

  it("rejects a reply that is not one of the three outcomes", async () => {
    reply({ status: "maybe" });
    await expect(
      checkSpeech(new Blob(["a"], { type: "audio/webm" })),
    ).rejects.toThrow();
    reply({ status: "ok" });
    await expect(
      checkSpeech(new Blob(["a"], { type: "audio/webm" })),
    ).rejects.toThrow();
  });
});
