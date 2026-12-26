import { act, fireEvent, screen, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { afterEach, expect, it, vi } from "vitest";
import { DiveSection } from "@/features/marketing/components/landing/dive-section";
import { DIVE_STOPS, stopProgress } from "@/features/marketing/lib/dive-motion";

const SCREEN = 1000;
const HEIGHT = 7600;

// jsdom has no layout: the section gets a height and a place that a test can scroll.
function scrollable() {
  let top = 0;
  vi.stubGlobal("innerHeight", SCREEN);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(
    HEIGHT,
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ top, height: HEIGHT, bottom: top + HEIGHT }) as DOMRect,
  );
  return async (progress: number) => {
    top = -(HEIGHT - SCREEN) * progress;
    await act(async () => {
      fireEvent.scroll(window);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
  };
}
afterEach(() => vi.unstubAllGlobals());

it("has the words of all five stops for screen readers", () => {
  renderWithIntl(<DiveSection />);
  expect(
    screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
  ).toEqual([
    "Bring the job posting",
    "Take a seat, answer out loud",
    "Get the follow-up",
    "See what was missing",
    "Say it better next time",
  ]);
});

it("moves the gauge along with the scroll", async () => {
  const scrollTo = scrollable();
  renderWithIntl(<DiveSection />);
  const gauge = screen.getByRole("navigation", {
    name: "Steps of a practice session",
  });
  const marks = within(gauge).getAllByRole("button");
  expect(marks).toHaveLength(DIVE_STOPS);
  for (const stop of [0, 2, 4]) {
    await scrollTo(stopProgress(stop));
    expect(marks[stop]).toHaveAttribute("aria-current", "step");
    expect(gauge.querySelectorAll("[aria-current]")).toHaveLength(1);
  }
});

it("goes to a stop from the gauge", () => {
  scrollable();
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  renderWithIntl(<DiveSection />);
  fireEvent.click(screen.getByRole("button", { name: "Get the follow-up" }));
  expect(scroll).toHaveBeenCalledWith({
    top: (HEIGHT - SCREEN) * stopProgress(2),
    behavior: "auto",
  });
});

it("shows the score of the report when the report is in front", async () => {
  const scrollTo = scrollable();
  renderWithIntl(<DiveSection />);
  await scrollTo(stopProgress(3));
  expect(screen.getByText("62")).toBeInTheDocument();
  await scrollTo(stopProgress(4));
  expect(screen.getByText("88")).toBeInTheDocument();
  expect(screen.getByText("+26")).toBeInTheDocument();
});
