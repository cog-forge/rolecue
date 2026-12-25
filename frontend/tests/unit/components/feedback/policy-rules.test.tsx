import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "@tests/helpers/intl";
import {
  PolicyRules,
  PolicySeverityBadge,
} from "@/components/feedback/policy-rules";

describe("PolicyRules", () => {
  it("shows each cited rule with its text and a link to it on the policy page", () => {
    renderWithIntl(
      <PolicyRules ruleIds={["JP-08", "JP-10"]} label="Rules to fix" />,
    );

    const items = within(
      screen.getByRole("list", { name: "Rules to fix" }),
    ).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("JP-08")).toBeInTheDocument();
    expect(within(items[1]).getByText("JP-10")).toBeInTheDocument();
    const link = within(items[1]).getByRole("link", {
      name: "No contact details (opens in a new tab)",
    });
    expect(link).toHaveAttribute("href", "/posting-policy#jp-10");
    expect(link).toHaveAttribute("target", "_blank");
    expect(
      within(items[1]).getByText(/must not contain an email address/),
    ).toBeInTheDocument();
  });

  it("reads in Vietnamese", () => {
    renderWithIntl(<PolicyRules ruleIds={["JP-10"]} />, { locale: "vi" });
    expect(
      screen.getByRole("link", {
        name: "Không ghi thông tin liên hệ (mở trong tab mới)",
      }),
    ).toHaveAttribute("href", "/posting-policy#jp-10");
    expect(screen.getByText(/Tin và JD không ghi email/)).toBeInTheDocument();
  });

  it("shows only the ID of a rule this build does not know", () => {
    renderWithIntl(<PolicyRules ruleIds={["JP-99"]} />);
    expect(screen.getByRole("listitem")).toHaveTextContent(/^JP-99$/);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows nothing, not even its label, for an empty list", () => {
    renderWithIntl(<PolicyRules ruleIds={[]} label="Rules to fix" />);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.queryByText("Rules to fix")).not.toBeInTheDocument();
  });
});

describe("PolicySeverityBadge", () => {
  it("names the severity in words in both languages", () => {
    const { unmount } = renderWithIntl(
      <PolicySeverityBadge severity="must_fix" />,
    );
    expect(screen.getByText("Must fix")).toBeInTheDocument();
    unmount();
    renderWithIntl(<PolicySeverityBadge severity="block" />, { locale: "vi" });
    expect(screen.getByText("Chặn")).toBeInTheDocument();
  });
});
