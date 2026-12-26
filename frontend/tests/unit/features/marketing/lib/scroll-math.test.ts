import { describe, expect, it } from "vitest";
import {
  mix,
  sectionProgress,
  smoothstep,
} from "@/features/marketing/lib/scroll-math";

describe("sectionProgress", () => {
  it("runs from the top of the section to its bottom", () => {
    expect(sectionProgress(0, 3000, 1000)).toBe(0);
    expect(sectionProgress(-1000, 3000, 1000)).toBe(0.5);
    expect(sectionProgress(-2000, 3000, 1000)).toBe(1);
  });

  it("stays between 0 and 1 outside the section", () => {
    expect(sectionProgress(400, 3000, 1000)).toBe(0);
    expect(sectionProgress(-9000, 3000, 1000)).toBe(1);
  });

  it("is done at once when the section fits on the screen", () => {
    expect(sectionProgress(300, 800, 1000)).toBe(1);
  });
});

it("eases both ends and keeps the middle", () => {
  expect([0, 0.5, 1].map(smoothstep)).toEqual([0, 0.5, 1]);
  expect(smoothstep(0.1)).toBeLessThan(0.1);
});

it("mixes two numbers", () => {
  expect(mix(10, 20, 0.25)).toBe(12.5);
});
