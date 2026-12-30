import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AudioLinesIcon } from "@/components/icons/animated/audio-lines";
import { SlidersHorizontalIcon } from "@/components/icons/animated/sliders-horizontal";

describe("Animated SVG icons initial attributes", () => {
  it("renders valid numeric x1/x2 attributes on SlidersHorizontalIcon", () => {
    const { container } = render(<SlidersHorizontalIcon size={16} />);
    const lines = container.querySelectorAll("line");
    expect(lines.length).toBe(9);
    for (const line of lines) {
      for (const attr of ["x1", "x2", "y1", "y2"]) {
        const val = line.getAttribute(attr);
        expect(val).not.toBeNull();
        expect(val).not.toBe("undefined");
        expect(Number.isFinite(Number(val))).toBe(true);
      }
    }
  });

  it("renders valid path commands on AudioLinesIcon", () => {
    const { container } = render(<AudioLinesIcon size={16} />);
    const paths = container.querySelectorAll("path");
    expect(paths.length).toBe(6);
    for (const path of paths) {
      const d = path.getAttribute("d");
      expect(d).not.toBeNull();
      expect(d).not.toBe("undefined");
      expect(d?.startsWith("M")).toBe(true);
    }
  });
});
