import { describe, expect, it } from "vitest";
import { floatTo16BitPcm } from "@/features/interview/audio/pcm-capture";

describe("floatTo16BitPcm", () => {
  it("maps silence, the edges and clips out-of-range samples", () => {
    expect(
      Array.from(floatTo16BitPcm(new Float32Array([0, 1, -1, 2, -2]))),
    ).toEqual([0, 32767, -32768, 32767, -32768]);
  });
});
