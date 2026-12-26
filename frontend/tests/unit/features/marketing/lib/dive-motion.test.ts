import { describe, expect, it } from "vitest";
import {
  activeStop,
  cardPose,
  cuePoint,
  DIVE_STOPS,
  diveDepth,
  diveExit,
  divePosition,
  dwell,
  stopProgress,
} from "@/features/marketing/lib/dive-motion";

const stops = Array.from({ length: DIVE_STOPS }, (_, stop) => stop);

describe("the stops of the dive", () => {
  it("rests on each stop at the scroll the depth gauge goes to", () => {
    for (const stop of stops) {
      const position = divePosition(stopProgress(stop));
      expect(dwell(position)).toBeCloseTo(stop);
      expect(activeStop(position)).toBe(stop);
    }
  });

  it("shows no stop while the page is still at the surface", () => {
    expect(activeStop(divePosition(0))).toBe(-1);
  });

  it("keeps the last stop until the section ends", () => {
    expect(activeStop(divePosition(1))).toBe(DIVE_STOPS - 1);
  });

  it("holds a stop still for a while before it moves on", () => {
    expect(dwell(2)).toBe(2);
    expect(dwell(2.2)).toBe(2);
    expect(dwell(2.5)).toBeCloseTo(2.5);
    expect(dwell(2.8)).toBe(3);
  });
});

describe("the depth of the water", () => {
  it("starts at the surface, is deepest at the follow-up and comes back up", () => {
    const depths = stops.map(diveDepth);
    expect(diveDepth(-0.55)).toBe(0);
    expect(Math.max(...depths)).toBe(depths[2]);
    expect(depths[4]).toBeLessThan(depths[3]);
  });

  it("rises out of the sea only after the last stop", () => {
    expect(diveExit(DIVE_STOPS - 1)).toBe(0);
    expect(diveExit(DIVE_STOPS)).toBe(1);
  });
});

describe("the pictures on the drum", () => {
  it("shows the one in front and hides those further away", () => {
    expect(cardPose(0, 800, false).opacity).toBe(1);
    expect(cardPose(2, 800, false).opacity).toBe(0);
    expect(cardPose(-2, 800, false).opacity).toBe(0);
  });

  it("puts the front picture above its neighbours", () => {
    const front = cardPose(0, 800, false).zIndex;
    expect(front).toBeGreaterThan(cardPose(1, 800, false).zIndex);
    expect(front).toBeGreaterThan(cardPose(-1, 800, false).zIndex);
  });

  it("shows one picture at a time on a phone", () => {
    expect(cardPose(1, 300, true).opacity).toBe(0);
  });
});

it("keeps Cue on the screen on the whole way down and up", () => {
  for (const small of [true, false])
    for (let position = -0.55; position <= 4.45; position += 0.05) {
      const { x, y } = cuePoint(position, small);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(0.75);
      expect(y).toBeGreaterThan(0.25);
      expect(y).toBeLessThan(0.8);
    }
});
