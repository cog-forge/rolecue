import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { MarketingHeader } from "@/features/marketing/components/marketing-header";

const mocks = vi.hoisted(() => ({
  session: null as { user: { id: string; role?: string } } | null,
  pending: false,
}));

vi.mock("@/lib/auth/client", () => ({
  authClient: {
    useSession: () => ({ data: mocks.session, isPending: mocks.pending }),
  },
}));
vi.mock("@/components/layout/language-switcher", () => ({
  LanguageSwitcher: () => <div data-testid="lang-switcher" />,
}));

beforeEach(() => {
  mocks.session = null;
  mocks.pending = false;
});

describe("MarketingHeader", () => {
  it("links to login when no session is active", () => {
    renderWithIntl(<MarketingHeader />);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("links to the user's workspace when a session is active", () => {
    mocks.session = { user: { id: "u-1", role: "recruiter" } };
    renderWithIntl(<MarketingHeader />);
    expect(
      screen.getByRole("link", { name: "Open workspace" }),
    ).toHaveAttribute("href", "/recruiter/dashboard");
  });

  it("does not call anybody signed out while the session is loading", () => {
    mocks.pending = true;
    renderWithIntl(<MarketingHeader />);
    expect(screen.getByText("Sign in")).toHaveClass("invisible");
  });

  it("offers the sections of the landing in the menu of a small screen", () => {
    renderWithIntl(<MarketingHeader />);
    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));
    const menu = within(screen.getByRole("dialog"));
    expect(
      menu.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual([
      "#how",
      "#room",
      "#recruiters",
      "#pricing",
      "#questions",
      "/login",
    ]);
  });
});
