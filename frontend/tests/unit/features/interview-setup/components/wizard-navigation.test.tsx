import { render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { WizardNavigation } from "@/features/interview-setup/components/wizard-navigation";
import { IntlWrapper } from "@tests/helpers/intl";

const mocks = vi.hoisted(() => ({ pathname: "", search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useSearchParams: () => new URLSearchParams(mocks.search),
}));

const profileId = "22222222-2222-4222-8222-222222222222";
const mount = () =>
  render(
    <IntlWrapper locale="en">
      <WizardNavigation />
    </IntlWrapper>,
  );
const steps = () =>
  within(
    screen.getByRole("navigation", { name: "Interview creation steps" }),
  ).getAllByRole("listitem");

beforeEach(() => {
  mocks.pathname = "/interviews/new/setup";
  mocks.search = "";
});

it("has three steps and locks the later ones until a Role Profile is chosen", () => {
  mount();
  expect(steps().map((step) => step.textContent)).toEqual([
    "1Role & topic (current step)",
    "2Interviewer & room Choose a Role Profile first.",
    "3Check & start Choose a Role Profile first.",
  ]);
  expect(screen.getAllByRole("link")).toHaveLength(1);
});

it("marks a step done only when the choice behind it was made", () => {
  mocks.pathname = "/interviews/new/preflight";
  mount();
  // A deep link to the last step without a Role Profile completes nothing.
  expect(steps()[0]).toHaveTextContent("1Role & topic");
  expect(steps()[1]).toHaveTextContent("2Interviewer & room");
});

it("links every step and keeps the choices once a Role Profile is chosen", () => {
  mocks.pathname = "/interviews/new/interviewer";
  mocks.search = `roleProfileId=${profileId}`;
  mount();
  expect(steps()[0]).toHaveTextContent(/^Role & topic \(done\)$/);
  expect(screen.getByRole("link", { name: "Check & start" })).toHaveAttribute(
    "href",
    `/interviews/new/preflight?roleProfileId=${profileId}`,
  );
});

it.each(["/interviews/new/job-description", "/interviews/new/skills"])(
  "stays out of the side page %s",
  (pathname) => {
    mocks.pathname = pathname;
    mount();
    expect(screen.queryByRole("navigation")).toBeNull();
  },
);
