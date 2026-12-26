import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Cue, cueMoods } from "@/components/cue/cue";

describe("Cue", () => {
  it.each(cueMoods)("draws %s as decoration only", (mood) => {
    const { container } = render(<Cue mood={mood} />);
    const drawing = container.querySelector("svg");
    expect(drawing).toHaveAttribute("aria-hidden", "true");
    expect(drawing).toHaveAttribute("data-cue", mood);
  });

  it("does not look while a password is typed", () => {
    const { container, rerender } = render(<Cue mood="hello" />);
    expect(container.querySelectorAll(".cue-eye")).toHaveLength(2);
    rerender(<Cue mood="hello" eyesShut />);
    expect(container.querySelectorAll(".cue-eye")).toHaveLength(0);
  });

  it("keeps two whales on one page apart", () => {
    const { container } = render(
      <>
        <Cue />
        <Cue />
      </>,
    );
    const ids = [...container.querySelectorAll("clipPath")].map(
      (clip) => clip.id,
    );
    expect(new Set(ids).size).toBe(2);
  });
});
