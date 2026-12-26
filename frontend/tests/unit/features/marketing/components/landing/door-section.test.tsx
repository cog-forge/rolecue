import { fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { beforeEach, expect, it, vi } from "vitest";
import { DoorSection } from "@/features/marketing/components/landing/door-section";

const play = vi.fn(() => Promise.resolve());
const pause = vi.fn();
beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pause);
});

it("describes the scene and has its five lines", () => {
  renderWithIntl(<DoorSection />);
  expect(
    screen.getAllByRole("img", { name: /the interviewer opens the door/ })
      .length,
  ).toBeGreaterThan(0);
  for (const line of [
    "Hands on the table.",
    "The door opens.",
    "Your interviewer walks in.",
    "“Hello!”",
    "Here we go.",
  ])
    expect(screen.getByText(line)).toBeInTheDocument();
});

// The test setup asks for reduced motion.
it("downloads no film when motion is reduced", () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  renderWithIntl(<DoorSection />);
  fireEvent.scroll(window);
  expect(fetch).not.toHaveBeenCalled();
});

it("is silent until the visitor turns the sound on", () => {
  renderWithIntl(<DoorSection />);
  expect(play).not.toHaveBeenCalled();
  const toggle = screen.getByRole("button", { name: "Turn sound on" });
  expect(toggle).toHaveAttribute("aria-pressed", "false");

  fireEvent.click(toggle);
  expect(play).toHaveBeenCalledTimes(1);
  expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(toggle).toHaveTextContent("Turn sound off");

  fireEvent.click(toggle);
  expect(pause).toHaveBeenCalled();
  expect(toggle).toHaveAttribute("aria-pressed", "false");
});
