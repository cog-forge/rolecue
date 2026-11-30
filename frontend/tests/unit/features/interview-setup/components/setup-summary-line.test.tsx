import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { SetupSummaryLine } from "@/features/interview-setup/components/setup-summary-line";

const profile = { label: "Role Profile", value: "Backend Engineer" };
const interviewer = { label: "Interviewer", value: "Minh" };
const details = [
  { label: "Voice", value: "Nữ VN" },
  { label: "Interview room", value: "Office" },
];

it("shows the summary heading and labels each interview setting", () => {
  render(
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
});

it("has one edit link with a descriptive name and a comfortable target", () => {
  render(
    <SetupSummaryLine
      title="Your interview"
      profile={profile}
      interviewer={interviewer}
      editHref="/interviews/new/interviewer?x=1"
      editLabel="Edit"
      editAriaLabel="Change interviewer"
    />,
  );
  const link = screen.getByRole("link", { name: "Change interviewer" });
  expect(link).toHaveAttribute("href", "/interviews/new/interviewer?x=1");
  expect(link).toHaveClass("min-h-11");
  expect(screen.getAllByRole("link")).toHaveLength(1);
});

it("omits the edit link when there is nowhere to edit", () => {
  render(
    <SetupSummaryLine
      title="Your interview"
      profile={profile}
      interviewer={interviewer}
    />,
  );
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

it("keeps a long value from breaking the line", () => {
  render(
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
