import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import {
  BreadcrumbLabelsProvider,
  useBreadcrumbLabel,
} from "@/components/layout/breadcrumb-labels";
import { WorkspaceBreadcrumb } from "@/components/layout/workspace-breadcrumb";
import { renderWithIntl } from "@tests/helpers/intl";

const posting = "44a287db-1454-4163-8822-0e0ab08be275";

function NamesPosting({ name }: { name: string }) {
  useBreadcrumbLabel(posting, name);
  return null;
}

function mount(pathname: string, name?: string, locale?: "en" | "vi") {
  return renderWithIntl(
    <BreadcrumbLabelsProvider>
      <WorkspaceBreadcrumb role="recruiter" pathname={pathname} />
      {name ? <NamesPosting name={name} /> : null}
    </BreadcrumbLabelsProvider>,
    { locale },
  );
}

describe("workspace breadcrumb", () => {
  it("adds one level per page, separated by chevrons, ending on the current page", () => {
    mount(`/recruiter/job-postings/${posting}/questions`, "Java Developer");
    const trail = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(
      within(trail).getByRole("link", { name: "Postings" }),
    ).toHaveAttribute("href", "/recruiter/job-postings");
    expect(
      within(trail).getByRole("link", { name: "Java Developer" }),
    ).toHaveAttribute("href", `/recruiter/job-postings/${posting}`);
    const current = within(trail).getByText("Interview Questions");
    expect(current).toHaveAttribute("aria-current", "page");
    expect(trail.querySelectorAll("svg.lucide-chevron-right")).toHaveLength(2);
  });

  it("says Details until the page has named its record, never the raw id", () => {
    mount(`/recruiter/job-postings/${posting}`, undefined, "vi");
    const trail = screen.getByRole("navigation", { name: /./ });
    expect(within(trail).getByText("Chi tiết")).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(trail).not.toHaveTextContent(posting);
  });

  it("does not repeat the page title while it is on screen", () => {
    mount("/recruiter/job-postings");
    expect(screen.queryByRole("navigation", { name: "Breadcrumb" })).toBeNull();
    const trail = screen.getByRole("navigation", {
      name: "Breadcrumb",
      hidden: true,
    });
    expect(
      within(trail).getAllByRole("listitem", { hidden: true }),
    ).toHaveLength(1);
    expect(within(trail).getByText("Postings")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("keeps the name while another page still shows the record", () => {
    const trail = (both: boolean) => (
      <BreadcrumbLabelsProvider>
        <WorkspaceBreadcrumb
          role="recruiter"
          pathname={`/recruiter/job-postings/${posting}`}
        />
        <NamesPosting name="Java Developer" />
        {both ? <NamesPosting name="Java Developer" /> : null}
      </BreadcrumbLabelsProvider>
    );
    const { rerender } = renderWithIntl(trail(true));
    rerender(trail(false));
    expect(screen.getByText("Java Developer")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});
