import { describe, expect, it } from "vitest";
import {
  addGradeBand,
  DEFAULT_GRADE_BANDS,
  gradeBand,
  gradeBandProblem,
} from "@/features/report/utils/grade-bands";

describe("grade bands", () => {
  it("colours red up to half, amber up to 70 percent and green above", () => {
    const colour = (earned: number, max: number) =>
      gradeBand(earned, max, DEFAULT_GRADE_BANDS)?.color;
    expect(colour(3, 14)).toBe("#dc2626");
    expect(colour(7, 14)).toBe("#dc2626");
    expect(colour(7, 10)).toBe("#d97706");
    expect(colour(71, 100)).toBe("#16a34a");
    expect(gradeBand(0, 0, DEFAULT_GRADE_BANDS)).toBeNull();
  });

  it("follows a Recruiter's own ranges", () => {
    const bands = [
      { up_to: 83, label: "Bad", color: "#000000" },
      { up_to: 100, label: "Good", color: "#ffffff" },
    ];
    expect(gradeBand(10, 12, bands)?.label).toBe("Good");
    expect(gradeBand(9, 12, bands)?.label).toBe("Bad");
  });

  it("names what stops a list from being saved", () => {
    expect(gradeBandProblem(DEFAULT_GRADE_BANDS)).toBeNull();
    const band = (up_to: number, color = "#000000") => ({
      up_to,
      label: "",
      color,
    });
    expect(gradeBandProblem([band(50), band(50), band(100)])).toBe("order");
    expect(gradeBandProblem([band(50), band(90)])).toBe("end");
    expect(gradeBandProblem([band(Number.NaN), band(100)])).toBe("range");
    expect(gradeBandProblem([band(100, "red")])).toBe("color");
  });

  it("adds a range by splitting the widest one, keeping the order", () => {
    const next = addGradeBand(DEFAULT_GRADE_BANDS, "#2563eb");
    expect(next?.map((band) => band.up_to)).toEqual([25, 50, 70, 100]);
    expect(gradeBandProblem(next!)).toBeNull();
  });
});
