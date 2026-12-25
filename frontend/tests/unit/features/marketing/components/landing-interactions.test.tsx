import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithIntl as render } from "@tests/helpers/intl";
import { expect, it, vi } from "vitest";
import { FaqSection } from "@/features/marketing/components/faq-section";
import { HeroLottieSequence } from "@/features/marketing/components/hero-lottie-sequence";
import { RoleCueLanding } from "@/features/marketing/components/rolecue-landing";
import { landingFocus } from "@/features/marketing/components/rolecue-landing-styles";
import { WorkWheelSection } from "@/features/marketing/components/work-wheel-section";

// The FAQ quotes the live practice price; these tests are about the copy, so the price read is fixed.
vi.mock("@/lib/pricing/use-public-prices", () => ({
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

it("renders the new hero with Walk in ready headline and Start now CTA", () => {
  render(<RoleCueLanding />);

  // Single semantic h1
  const heading = screen.getByRole("heading", {
    level: 1,
    name: "Walk in ready.",
  });
  expect(heading).toBeInTheDocument();

  // CTA button pointing to canonical new interview route
  const cta = screen.getByRole("link", { name: /start now/i });
  expect(cta).toBeInTheDocument();
  expect(cta).toHaveAttribute("href", "/interviews/new/job-description");

  // Supporting copy and role-based factual pocket
  expect(
    screen.getByText("Practice the role before the room."),
  ).toBeInTheDocument();
  expect(screen.getByText("Real interview practice")).toBeInTheDocument();
  expect(
    screen.getByText(/Get feedback, build confidence/),
  ).toBeInTheDocument();
  expect(screen.getByText("ROLE-BASED")).toBeInTheDocument();
  expect(screen.getByText(/Practice from the actual/)).toBeInTheDocument();
});

it("renders the navbar and mobile navigation trigger", () => {
  render(<RoleCueLanding />);

  expect(
    screen.getByRole("navigation", { name: "Main navigation" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Open navigation" }),
  ).toBeInTheDocument();
});

it("respects reduced-motion preference in the Lottie sequence", () => {
  // When matchMedia matches prefers-reduced-motion: reduce
  const originalMatchMedia = window.matchMedia;
  window.matchMedia = (query: string) => ({
    matches: query.includes("prefers-reduced-motion"),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });

  try {
    const { container } = render(<HeroLottieSequence />);
    const sequenceEl = container.querySelector(
      '[data-testid="hero-lottie-sequence"]',
    );
    expect(sequenceEl).toBeInTheDocument();
    // Reduced motion must stay on Interview.lottie (step "interview")
    expect(sequenceEl).toHaveAttribute("data-active-step", "interview");
  } finally {
    window.matchMedia = originalMatchMedia;
  }
});

it("moves through the RoleCue artwork", async () => {
  const width = vi
    .spyOn(HTMLElement.prototype, "clientWidth", "get")
    .mockReturnValue(1440);
  const height = vi
    .spyOn(HTMLElement.prototype, "clientHeight", "get")
    .mockReturnValue(684);
  try {
    render(<WorkWheelSection />);
    const choice = screen.getByRole("button", {
      name: "Show Set up your session",
    });
    fireEvent.click(choice);
    await waitFor(() => expect(choice).toHaveAttribute("aria-pressed", "true"));
    await waitFor(() =>
      expect(
        screen.getByRole("listbox", { name: "The practice loop" }),
      ).toBeVisible(),
    );
  } finally {
    width.mockRestore();
    height.mockRestore();
  }
});

it("opens and closes an FAQ response with shadcn Accordion state", async () => {
  render(<FaqSection />);

  const question = screen.getByRole("button", {
    name: /can i start for free/i,
  });
  fireEvent.click(question);

  expect(question).toHaveAttribute("aria-expanded", "true");
  await waitFor(() =>
    expect(
      screen.getByText(/starting a practice session costs 5 coins/i),
    ).toBeVisible(),
  );

  fireEvent.click(question);
  expect(question).toHaveAttribute("aria-expanded", "false");
});

it("shows the landing header in the active language and offers the language switcher", () => {
  render(<RoleCueLanding />, { locale: "vi" });
  const signIn = screen.getAllByRole("link", { name: "Đăng nhập" });
  expect(signIn.length).toBeGreaterThan(0);
  expect(
    screen.getByRole("button", { name: "Đổi ngôn ngữ: Tiếng Việt" }),
  ).toBeInTheDocument();
});

it("links to pricing, privacy, terms and the posting policy from a dedicated landing footer landmark", () => {
  render(<RoleCueLanding />);
  const footerNav = screen.getByRole("navigation", {
    name: "Footer navigation",
  });
  expect(
    within(footerNav).getByRole("link", { name: "Pricing" }),
  ).toHaveAttribute("href", "/pricing");
  expect(
    within(footerNav).getByRole("link", { name: "Privacy" }),
  ).toHaveAttribute("href", "/privacy");
  expect(
    within(footerNav).getByRole("link", { name: "Terms" }),
  ).toHaveAttribute("href", "/terms");
  expect(
    within(footerNav).getByRole("link", { name: "Job Posting Policy" }),
  ).toHaveAttribute("href", "/posting-policy");
});

it("uses the defined --ring focus token and renders Lucide stickers instead of emoji in FAQ", () => {
  expect(landingFocus).toContain("--ring");
  expect(landingFocus).not.toContain("--rolecue-focus");

  const { container } = render(<FaqSection />);
  expect(container.textContent).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
});

it("advances feature carousel tabs with labelled icon controls", () => {
  render(<RoleCueLanding />);
  const nextBtn = screen.getByRole("button", { name: "Next feature" });
  expect(nextBtn).toHaveAttribute("title", "Next feature");
  const secondTab = screen.getByRole("tab", {
    name: /Voice-first conversations/,
  });
  expect(secondTab).toHaveAttribute("aria-selected", "false");

  fireEvent.click(nextBtn);
  expect(secondTab).toHaveAttribute("aria-selected", "true");
});
