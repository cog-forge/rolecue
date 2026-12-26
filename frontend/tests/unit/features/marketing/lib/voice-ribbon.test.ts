import { expect, it } from "vitest";
import { ribbonHeight } from "@/features/marketing/lib/voice-ribbon";

const ribbon = { substance: 1, color: "#1c5cc4", phase: 0 };

it("brings every line together at both ends", () => {
  for (const line of [0, 12, 25]) {
    expect(ribbonHeight(ribbon, line, 0, 1.5)).toBeCloseTo(0);
    expect(ribbonHeight(ribbon, line, 1, 1.5)).toBeCloseTo(0);
  }
});

it("stays inside its amplitude", () => {
  for (let along = 0; along <= 1; along += 0.02)
    for (const seconds of [0, 3, 10])
      expect(
        Math.abs(ribbonHeight(ribbon, 0, along, seconds)),
      ).toBeLessThanOrEqual(1);
});

it("moves with time", () => {
  expect(ribbonHeight(ribbon, 3, 0.4, 0)).not.toBeCloseTo(
    ribbonHeight(ribbon, 3, 0.4, 1),
  );
});
