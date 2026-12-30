import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { SectionTabs } from "@/features/recruiter/navigation/components/section-tabs";

const mocks = vi.hoisted(() => ({ pathname: "/recruiter/applications" }));
vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useSearchParams: () => new URLSearchParams(),
}));

describe("SectionTabs", () => {
  beforeEach(() => {
    mocks.pathname = "/recruiter/applications";
  });

  it("links the CV inbox and the interview results and marks the current one", () => {
    renderWithIntl(<SectionTabs section="candidates" />);
    const nav = screen.getByRole("navigation", { name: "Candidate sections" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "CV Inbox" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const results = screen.getByRole("link", { name: "Interview Results" });
    expect(results).toHaveAttribute("href", "/recruiter/interview-results");
    expect(results).not.toHaveAttribute("aria-current");
  });

  it("keeps the library tab active on a nested question page", () => {
    mocks.pathname = "/recruiter/rubrics";
    renderWithIntl(<SectionTabs section="library" />);
    expect(
      screen.getByRole("link", { name: "Scoring Guides" }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Questions" })).not.toHaveAttribute(
      "aria-current",
    );
  });
});
