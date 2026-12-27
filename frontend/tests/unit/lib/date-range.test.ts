import { describe, expect, it } from "vitest";
import {
  ANY_TIME,
  dayStart,
  lastDays,
  rangeInstants,
  thisMonth,
} from "@/lib/date-range";

const now = new Date(2026, 11, 27, 15, 30);

describe("date ranges", () => {
  it("counts today as one of the last days", () => {
    expect(lastDays(7, now)).toEqual({ from: "2026-12-21", to: "2026-12-27" });
    expect(lastDays(1, now)).toEqual({ from: "2026-12-27", to: "2026-12-27" });
    expect(thisMonth(now)).toEqual({ from: "2026-12-01", to: "2026-12-27" });
  });

  it("ends at midnight after the last day, so that day is included", () => {
    const { from, to } = rangeInstants({
      from: "2026-12-31",
      to: "2026-12-31",
    });
    expect(from).toBe(new Date(2026, 11, 31).toISOString());
    expect(to).toBe(new Date(2027, 0, 1).toISOString());
    expect(rangeInstants(ANY_TIME)).toEqual({ from: null, to: null });
  });

  it("refuses what is not a day", () => {
    expect(dayStart("2026-02-30")).toBeNull();
    expect(dayStart("yesterday")).toBeNull();
    expect(dayStart(null)).toBeNull();
  });
});
