import { describe, expect, it } from "vitest";
import { coverCrop } from "@/features/marketplace/portrait-stage";

describe("coverCrop", () => {
  it("crops the sides of a wider backdrop and keeps the full height", () => {
    expect(
      coverCrop({ width: 1000, height: 600 }, { width: 480, height: 600 }),
    ).toEqual({ x: 260, y: 0, width: 480, height: 600 });
  });
  it("crops top and bottom of a taller backdrop", () => {
    expect(
      coverCrop({ width: 480, height: 1200 }, { width: 480, height: 600 }),
    ).toEqual({ x: 0, y: 300, width: 480, height: 600 });
  });
  it("scales a smaller backdrop up while keeping the aspect ratio", () => {
    const crop = coverCrop(
      { width: 240, height: 300 },
      { width: 480, height: 600 },
    );
    expect(crop).toEqual({ x: 0, y: 0, width: 240, height: 300 });
  });
});
