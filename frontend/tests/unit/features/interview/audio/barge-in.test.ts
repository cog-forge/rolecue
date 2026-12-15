import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  classifyInterruption,
  createBargeIn,
} from "@/features/interview/audio/barge-in";

const question =
  "Tell me how you would design a rate limiter for a public API with bursty traffic.";

describe("classifyInterruption", () => {
  it("ignores the interviewer's own voice picked up by the microphone", () => {
    expect(
      classifyInterruption("design a rate limiter for a public API", question),
    ).toBe("echo");
  });

  it("ignores fillers and short acknowledgements", () => {
    expect(classifyInterruption("yeah okay", question)).toBe("filler");
    expect(classifyInterruption("Um, sorry.", question)).toBe("filler");
    expect(classifyInterruption("", question)).toBe("filler");
  });

  it("recognises a request to hear the question again", () => {
    expect(
      classifyInterruption("Sorry, could you say that again?", question),
    ).toBe("repeat");
    expect(classifyInterruption("Pardon?", question)).toBe("repeat");
    expect(classifyInterruption("I didn't catch that", question)).toBe(
      "repeat",
    );
  });

  it("treats anything else as an ask", () => {
    expect(classifyInterruption("Do you mean the cache layer?", question)).toBe(
      "ask",
    );
    expect(classifyInterruption("um so I think", question)).toBe("ask");
  });
});

function setup(playing = question) {
  const playback = {
    duck: vi.fn(),
    hold: vi.fn(),
    unhold: vi.fn(),
    stop: vi.fn(),
  };
  const onRepeat = vi.fn();
  const onAsk = vi.fn();
  const bargeIn = createBargeIn({
    playback,
    onRepeat,
    onAsk,
    playingText: () => playing,
  });
  return { playback, onRepeat, onAsk, bargeIn };
}

describe("createBargeIn", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("ducks at once and restores the volume after a short sound", () => {
    const { playback, bargeIn } = setup();
    bargeIn.handle({ type: "speech.started" });
    expect(playback.duck).toHaveBeenLastCalledWith(0.2);
    vi.advanceTimersByTime(300);
    bargeIn.handle({ type: "speech.stopped" });
    expect(playback.duck).toHaveBeenLastCalledWith(1);
    vi.advanceTimersByTime(5_000);
    expect(playback.hold).not.toHaveBeenCalled();
  });

  it("holds the audio after 600 ms of speech, and continues 3 s after it stops without words", () => {
    const { playback, bargeIn } = setup();
    bargeIn.handle({ type: "speech.started" });
    vi.advanceTimersByTime(599);
    expect(playback.hold).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(playback.hold).toHaveBeenCalledTimes(1);
    bargeIn.handle({ type: "speech.stopped" });
    vi.advanceTimersByTime(2_999);
    expect(playback.unhold).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(playback.unhold).toHaveBeenCalledTimes(1);
    expect(playback.duck).toHaveBeenLastCalledWith(1);
  });

  it("continues after a filler or an echo", () => {
    const { playback, bargeIn, onAsk } = setup();
    bargeIn.handle({ type: "speech.started" });
    vi.advanceTimersByTime(700);
    bargeIn.handle({ type: "speech.stopped" });
    bargeIn.handle({ type: "transcript", text: "yeah" });
    expect(playback.unhold).toHaveBeenCalledTimes(1);
    expect(playback.duck).toHaveBeenLastCalledWith(1);
    expect(onAsk).not.toHaveBeenCalled();
  });

  it("sends an ask and never continues the old audio", () => {
    const { playback, bargeIn, onAsk } = setup();
    bargeIn.handle({ type: "speech.started" });
    vi.advanceTimersByTime(700);
    bargeIn.handle({ type: "speech.stopped" });
    bargeIn.handle({ type: "transcript", text: "Do you mean the cache?" });
    expect(playback.stop).toHaveBeenCalledTimes(1);
    expect(onAsk).toHaveBeenCalledWith("Do you mean the cache?");
    vi.advanceTimersByTime(10_000);
    expect(playback.unhold).not.toHaveBeenCalled();
  });

  it("sends a repeat for a request to hear it again", () => {
    const { playback, bargeIn, onRepeat, onAsk } = setup();
    bargeIn.handle({ type: "speech.started" });
    bargeIn.handle({ type: "transcript", text: "Could you repeat that?" });
    expect(playback.stop).toHaveBeenCalledTimes(1);
    expect(onRepeat).toHaveBeenCalledTimes(1);
    expect(onAsk).not.toHaveBeenCalled();
  });

  it("reset clears every timer", () => {
    const { playback, bargeIn } = setup();
    bargeIn.handle({ type: "speech.started" });
    bargeIn.reset();
    vi.advanceTimersByTime(10_000);
    expect(playback.hold).not.toHaveBeenCalled();
    expect(playback.unhold).not.toHaveBeenCalled();
  });
});
