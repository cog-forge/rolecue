import { screen, within } from "@testing-library/react";
import { renderWithIntl as render } from "@tests/helpers/intl";
import { expect, it, vi } from "vitest";
import { HeroLottieSequence } from "@/features/marketing/components/hero-lottie-sequence";
import { RoleCueLanding } from "@/features/marketing/components/rolecue-landing";

vi.mock("@/lib/pricing/use-public-prices", () => ({
  usePublicPrices: () => ({ practice_coins: 5 }),
  usePriceCopyValues: () => ({ practice: 5, interviewSlot: 1, avatarSlot: 1 }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

// The header asks Better Auth for the session. A real session store schedules its cleanup a second after the
// last render, which can fire after this file's jsdom is gone ("window is not defined"), so a visitor is fixed.
vi.mock("@/lib/auth/client", () => ({
  authClient: { useSession: () => ({ data: null, isPending: false }) },
}));

it("has one main heading and leads to a practice session", () => {
  render(<RoleCueLanding />);
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  expect(
    screen.getByRole("heading", { level: 1, name: "Walk in ready." }),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Start now" })).toHaveAttribute(
    "href",
    "/interviews/new/job-description",
  );
});

it("sends new visitors to the sign-up page", () => {
  render(<RoleCueLanding />);
  for (const name of [
    "RoleCue for recruiters",
    "Create account",
    "Get started",
  ])
    expect(screen.getByRole("link", { name })).toHaveAttribute(
      "href",
      "/register",
    );
});

it("has a place on the page for every link in the header", () => {
  const { container } = render(<RoleCueLanding />);
  const nav = screen.getByRole("navigation", { name: "Main navigation" });
  const anchors = within(nav)
    .getAllByRole("link")
    .map((link) => link.getAttribute("href") ?? "")
    .filter((href) => href.startsWith("#"));
  expect(anchors).toHaveLength(5);
  for (const anchor of anchors)
    expect(container.querySelector(anchor)).toBeInTheDocument();
});

it("marks itself so that only this page gets the landing colours", () => {
  const { container } = render(<RoleCueLanding />);
  expect(container.firstElementChild).toHaveAttribute("data-landing");
  expect(container.firstElementChild).toHaveAttribute(
    "data-rolecue-theme",
    "light",
  );
});

it("links to pricing, privacy, terms and the posting policy from the footer", () => {
  render(<RoleCueLanding />);
  const footer = screen.getByRole("navigation", { name: "Footer navigation" });
  for (const [name, href] of [
    ["Pricing", "/pricing"],
    ["Privacy", "/privacy"],
    ["Terms", "/terms"],
    ["Job Posting Policy", "/posting-policy"],
  ])
    expect(within(footer).getByRole("link", { name })).toHaveAttribute(
      "href",
      href,
    );
});

it("says that the candidates are an example", () => {
  render(<RoleCueLanding />);
  expect(
    screen.getByText("An example. The names, answers and scores are made up."),
  ).toBeInTheDocument();
});

// The test setup asks for reduced motion.
it("rests on the interview when motion is reduced", () => {
  render(<HeroLottieSequence />);
  expect(screen.getByTestId("hero-lottie-sequence")).toHaveAttribute(
    "data-active-step",
    "interview",
  );
});

it("stays on the picture it is given", () => {
  render(<HeroLottieSequence only="hired" reducedMotion={false} />);
  expect(screen.getByTestId("hero-lottie-sequence")).toHaveAttribute(
    "data-active-step",
    "hired",
  );
});
