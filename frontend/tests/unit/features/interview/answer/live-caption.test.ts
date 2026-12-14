import { beforeEach, describe, expect, it } from "vitest";
import {
  createLiveCaption,
  getSpeechRecognition,
} from "@/features/interview/answer/live-caption";
import { FakeRecognition } from "./fake-recognition";

const setup = () => createLiveCaption({ Recognition: FakeRecognition });

beforeEach(() => {
  FakeRecognition.instances = [];
});

describe("getSpeechRecognition", () => {
  it("prefers the standard name, then the webkit one", () => {
    expect(getSpeechRecognition({})).toBeNull();
    expect(
      getSpeechRecognition({ webkitSpeechRecognition: FakeRecognition }),
    ).toBe(FakeRecognition);
    class Standard extends FakeRecognition {}
    expect(
      getSpeechRecognition({
        SpeechRecognition: Standard,
        webkitSpeechRecognition: FakeRecognition,
      }),
    ).toBe(Standard);
  });
});

describe("createLiveCaption", () => {
  it("is unavailable without a recognizer", () => {
    const caption = createLiveCaption({ Recognition: null });
    expect(caption.getSnapshot().available).toBe(false);
    caption.start();
    expect(FakeRecognition.instances).toHaveLength(0);
    expect(caption.getSnapshot().listening).toBe(false);
  });

  it("listens in en-US with interim results", () => {
    const caption = setup();
    caption.start();
    caption.start();
    const recognition = FakeRecognition.last()!;
    expect(FakeRecognition.instances).toHaveLength(1);
    expect(recognition).toMatchObject({
      lang: "en-US",
      continuous: true,
      interimResults: true,
      started: 1,
    });
    expect(caption.getSnapshot()).toEqual({
      available: true,
      listening: true,
      text: "",
    });
  });

  it("joins finals and the current interim", () => {
    const caption = setup();
    caption.start();
    const recognition = FakeRecognition.last()!;
    recognition.emit(["I build", true], [" APIs in", false]);
    expect(caption.getSnapshot().text).toBe("I build APIs in");
    recognition.emit(["I build", true], [" APIs in Go", true]);
    expect(caption.getSnapshot().text).toBe("I build APIs in Go");
  });

  it("restarts after an end it did not ask for and keeps the text", () => {
    const caption = setup();
    caption.start();
    FakeRecognition.last()!.emit(["I build APIs", true]);
    FakeRecognition.last()!.end();
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(FakeRecognition.last()!.started).toBe(1);
    FakeRecognition.last()!.emit(["in Go", false]);
    expect(caption.getSnapshot()).toMatchObject({
      listening: true,
      text: "I build APIs in Go",
    });
  });

  it("keeps interim words heard just before an end", () => {
    const caption = setup();
    caption.start();
    FakeRecognition.last()!.emit(["I build", true], [" APIs", false]);
    caption.stop();
    FakeRecognition.last()!.end();
    expect(caption.getSnapshot().text).toBe("I build APIs");
  });

  it("does not restart after stop", () => {
    const caption = setup();
    caption.start();
    FakeRecognition.last()!.emit(["I build", true]);
    caption.stop();
    caption.stop();
    expect(FakeRecognition.last()!.stopped).toBe(1);
    FakeRecognition.last()!.end();
    expect(FakeRecognition.instances).toHaveLength(1);
    expect(caption.getSnapshot()).toMatchObject({
      listening: false,
      text: "I build",
    });
  });

  it("starts again after a stop on a new recognizer", () => {
    const caption = setup();
    caption.start();
    caption.stop();
    FakeRecognition.last()!.end();
    caption.start();
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(caption.getSnapshot().listening).toBe(true);
  });

  it("continues when started again before a stopping run ends", () => {
    const caption = setup();
    caption.start();
    caption.stop();
    caption.start();
    expect(caption.getSnapshot().listening).toBe(true);
    FakeRecognition.last()!.end();
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(caption.getSnapshot().listening).toBe(true);
  });

  it.each(["not-allowed", "service-not-allowed", "network", "audio-capture"])(
    "stops for good on a fatal error (%s)",
    (error) => {
      const caption = setup();
      caption.start();
      FakeRecognition.last()!.fail(error);
      FakeRecognition.last()!.end();
      expect(FakeRecognition.instances).toHaveLength(1);
      expect(caption.getSnapshot()).toMatchObject({
        available: false,
        listening: false,
      });
      caption.start();
      expect(FakeRecognition.instances).toHaveLength(1);
    },
  );

  it.each(["no-speech", "aborted"])("ignores %s", (error) => {
    const caption = setup();
    caption.start();
    FakeRecognition.last()!.fail(error);
    FakeRecognition.last()!.end();
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(caption.getSnapshot().available).toBe(true);
  });

  it("is unavailable when the recognizer refuses to start", () => {
    class Throwing extends FakeRecognition {
      start(): void {
        throw new Error("InvalidStateError");
      }
    }
    const caption = createLiveCaption({ Recognition: Throwing });
    caption.start();
    expect(caption.getSnapshot()).toMatchObject({
      available: false,
      listening: false,
    });
  });

  it("reset clears the text", () => {
    const caption = setup();
    caption.start();
    FakeRecognition.last()!.emit(["I build", true]);
    FakeRecognition.last()!.end();
    caption.reset();
    expect(caption.getSnapshot().text).toBe("");
    FakeRecognition.last()!.emit(["Go", true]);
    expect(caption.getSnapshot().text).toBe("Go");
  });

  it("notifies on change and keeps the snapshot when nothing changed", () => {
    const caption = setup();
    let calls = 0;
    const unsubscribe = caption.subscribe(() => (calls += 1));
    const before = caption.getSnapshot();
    caption.stop();
    expect(caption.getSnapshot()).toBe(before);
    expect(calls).toBe(0);
    caption.start();
    expect(calls).toBe(1);
    unsubscribe();
    caption.stop();
    expect(calls).toBe(1);
  });

  it("dispose aborts and drops the handlers", () => {
    const caption = setup();
    caption.start();
    const recognition = FakeRecognition.last()!;
    caption.dispose();
    expect(recognition.aborted).toBe(1);
    expect(recognition.onend).toBeNull();
    expect(caption.getSnapshot().listening).toBe(false);
  });
});
