import { describe, expect, it } from "vitest";
import { createWarmth } from "@/components/avatar-viewer/body/warmth";

describe("createWarmth", () => {
  it("smiles to open a question and again to hand the floor over", () => {
    const warmth = createWarmth(() => 0.5);
    expect(warmth(0.1, "speaking", null)).toBeGreaterThan(0.5);
    for (let i = 0; i < 25; i++) warmth(0.1, "speaking", null);
    expect(warmth(0.1, "speaking", null)).toBeLessThan(0.2);
    expect(warmth(0.1, "listening", null)).toBe(1);
  });

  it("smiles when it agrees and not while it weighs something", () => {
    const warmth = createWarmth(() => 0.5);
    expect(warmth(0.1, "listening", "encouraging")).toBe(1);
    expect(warmth(0.1, "listening", "curious")).toBeLessThan(0.2);
    expect(warmth(0.1, "processing", null)).toBeLessThan(0.2);
  });

  it("smiles lightly now and then while it only listens", () => {
    const warmth = createWarmth(() => 0.5);
    const seen = Array.from({ length: 300 }, () =>
      warmth(0.1, "listening", null),
    );
    expect(seen.filter((value) => value > 0.4).length).toBeGreaterThan(20);
    expect(seen.filter((value) => value < 0.2).length).toBeGreaterThan(100);
  });
});
