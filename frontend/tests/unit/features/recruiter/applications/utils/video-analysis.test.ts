import { describe, expect, it } from "vitest";
import {
  activeEventIndex,
  formatEventRange,
  formatVideoTime,
  isInFlight,
} from "@/features/recruiter/applications/utils/video-analysis";
import type {
  VideoAnalysis,
  VideoAnalysisEvent,
} from "@/features/recruiter/applications/schemas/video-analysis-schema";

const event = (
  start: number | null,
  end: number | null,
): VideoAnalysisEvent => ({
  type: "PHONE_USAGE",
  start_ms: start,
  end_ms: end,
  description: "d",
  evidence: "e",
});

describe("formatVideoTime", () => {
  it.each([
    [0, "0:00"],
    [999, "0:00"],
    [5_000, "0:05"],
    [14_250, "0:14"],
    [62_000, "1:02"],
    [3_723_000, "1:02:03"],
    [-5, "0:00"],
  ])("%i ms is %s", (ms, text) => {
    expect(formatVideoTime(ms)).toBe(text);
  });
});

describe("formatEventRange", () => {
  it("shows a range, a start alone, or nothing", () => {
    expect(formatEventRange(event(14_250, 19_950))).toBe("0:14 – 0:19");
    expect(formatEventRange(event(14_250, null))).toBe("0:14");
    expect(formatEventRange(event(14_250, 14_250))).toBe("0:14");
    expect(formatEventRange(event(14_250, 1_000))).toBe("0:14");
    expect(formatEventRange(event(null, 5_000))).toBeNull();
  });
});

describe("activeEventIndex", () => {
  const events = [event(1_000, 2_000), event(10_000, null), event(null, null)];
  it("finds the event the video is showing", () => {
    expect(activeEventIndex(events, 0)).toBe(-1);
    expect(activeEventIndex(events, 1_500)).toBe(0);
    expect(activeEventIndex(events, 2_001)).toBe(-1);
  });
  it("holds an event without an end for 3 seconds", () => {
    expect(activeEventIndex(events, 12_900)).toBe(1);
    expect(activeEventIndex(events, 13_001)).toBe(-1);
  });
  it("never marks an event without a start", () => {
    expect(activeEventIndex([event(null, null)], 0)).toBe(-1);
  });
  it("marks the later one where events overlap", () => {
    expect(
      activeEventIndex([event(1_000, 9_000), event(2_000, 3_000)], 2_500),
    ).toBe(1);
  });
});

describe("isInFlight", () => {
  const analysis = (status: VideoAnalysis["status"]) =>
    ({ status }) as VideoAnalysis;
  it("is true only while queued or running", () => {
    expect(isInFlight(analysis("queued"))).toBe(true);
    expect(isInFlight(analysis("running"))).toBe(true);
    expect(isInFlight(analysis("succeeded"))).toBe(false);
    expect(isInFlight(analysis("failed"))).toBe(false);
    expect(isInFlight(null)).toBe(false);
    expect(isInFlight(undefined)).toBe(false);
  });
});
