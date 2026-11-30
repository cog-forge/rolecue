import { describe, expect, it } from "vitest";
import {
  percentChange,
  pointChange,
} from "@/features/recruiter/dashboard/utils/compare";

describe("percentChange", () => {
  it("is relative to the previous period", () => {
    expect(percentChange(12, 8)).toEqual({ kind: "up", amount: 50 });
    expect(percentChange(3, 6)).toEqual({ kind: "down", amount: 50 });
  });

  it("says flat when nothing moved, including zero against zero", () => {
    expect(percentChange(5, 5)).toEqual({ kind: "flat" });
    expect(percentChange(0, 0)).toEqual({ kind: "flat" });
  });

  it("says new instead of dividing by zero", () => {
    expect(percentChange(4, 0)).toEqual({ kind: "new" });
  });

  it("can drop to zero", () => {
    expect(percentChange(0, 4)).toEqual({ kind: "down", amount: 100 });
  });
});

describe("pointChange", () => {
  it("is the difference in points, rounded to one decimal", () => {
    expect(pointChange(72.55, 70)).toEqual({ kind: "up", amount: 2.6 });
    expect(pointChange(68.2, 70.1)).toEqual({ kind: "down", amount: 1.9 });
  });

  it("is flat below a tenth of a point", () => {
    expect(pointChange(70.04, 70)).toEqual({ kind: "flat" });
  });

  it("has nothing to compare when either period has no score", () => {
    expect(pointChange(null, 70)).toEqual({ kind: "none" });
    expect(pointChange(70, null)).toEqual({ kind: "none" });
    expect(pointChange(null, null)).toEqual({ kind: "none" });
  });
});
