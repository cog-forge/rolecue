import { screen, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { expect, it } from "vitest";
import en from "@/lib/i18n/messages/en";
import vi from "@/lib/i18n/messages/vi";
import { SetupSummaryLine } from "@/features/interview-setup/components/setup-summary-line";

const profile = { label: "Role Profile", value: "Backend Engineer" };
const interviewer = { label: "Interviewer", value: "Minh" };
const details = [
  { label: "Voice", value: "Nữ VN" },
  { label: "Interview room", value: "Office" },
];

it("shows the summary heading and labels each interview setting", () => {
  renderWithIntl(
    <SetupSummaryLine
      title="Your interview"
      profile={profile}
      interviewer={interviewer}
      details={details}
      editHref="/interviews/new/interviewer?x=1"
      editLabel="Edit"
      editAriaLabel="Change interviewer"
    />,
  );
  const group = screen.getByRole("group", { name: "Your interview" });
  expect(
    within(group).getByRole("heading", { name: "Your interview" }),
  ).toBeVisible();
  for (const text of ["Backend Engineer", "Minh", "Nữ VN", "Office"])
    expect(within(group).getByText(text)).toBeVisible();
  for (const label of [
    "Role Profile",
    "Interviewer",
    "Voice",
    "Interview room",
  ])
    expect(within(group).getByText(label)).toBeVisible();
  // The recording policy says the interviewer is AI; the card does not repeat it.
  expect(
    within(group).queryByText("The interviewer is AI, not a real person."),
  ).not.toBeInTheDocument();
});

it("has one edit link with a descriptive name and a comfortable target", () => {
  renderWithIntl(
    <SetupSummaryLine
      title="Your interview"
      profile={profile}
      interviewer={interviewer}
      editHref="/interviews/new/interviewer?x=1"
      editLabel="Edit"
      editAriaLabel="Edit interviewer"
    />,
  );
  const link = screen.getByRole("link", { name: "Edit interviewer" });
  expect(link).toHaveAttribute("href", "/interviews/new/interviewer?x=1");
  expect(link).toHaveClass("min-h-11");
  expect(screen.getAllByRole("link")).toHaveLength(1);
});

it("keeps edit accessible names containing the visible edit label in en and vi (WCAG 2.5.3)", () => {
  for (const summary of [
    en.candidate.setup.readiness.summary,
    vi.candidate.setup.readiness.summary,
  ]) {
    expect(summary.changeProfile.toLowerCase()).toContain(
      summary.edit.toLowerCase(),
    );
    expect(summary.changeInterviewer.toLowerCase()).toContain(
      summary.edit.toLowerCase(),
    );
  }
});

it("omits the edit link when there is nowhere to edit", () => {
  renderWithIntl(
    <SetupSummaryLine
      title="Your interview"
      profile={profile}
      interviewer={interviewer}
    />,
  );
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

it("keeps a long value from breaking the line", () => {
  renderWithIntl(
    <SetupSummaryLine
      title="Your interview"
      profile={{ ...profile, value: "A".repeat(200) }}
      interviewer={interviewer}
    />,
  );
  expect(screen.getByText("A".repeat(200))).toHaveClass(
    "[overflow-wrap:anywhere]",
  );
});
