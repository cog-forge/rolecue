import { fireEvent, render, screen } from "@testing-library/react";
import Link from "next/link";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PanelTable } from "@/components/data-table/data-panel";

const opened = vi.fn((event: { preventDefault: () => void }) =>
  event.preventDefault(),
);

function mount(rowLink = true) {
  render(
    <PanelTable
      rows={[{ id: "1", name: "Backend Engineer" }]}
      columns={[
        { id: "name", header: "Name", cell: (row) => row.name },
        { id: "more", header: "More", cell: () => <button>More</button> },
      ]}
      getRowId={(row) => row.id}
      label="Interviews"
      rowAction={() => (
        <Link
          href="/reports/1"
          onClick={opened}
          {...(rowLink ? { "data-row-link": true } : {})}
        >
          Open
        </Link>
      )}
    />,
  );
}

describe("a row that opens", () => {
  beforeEach(() => {
    opened.mockClear();
  });

  it("follows its link from anywhere on the row", () => {
    mount();
    fireEvent.click(screen.getByText("Backend Engineer"));
    expect(opened).toHaveBeenCalledOnce();
  });

  it("leaves the other controls on the row alone", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(opened).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "Open" }));
    expect(opened).toHaveBeenCalledOnce();
  });

  it("does nothing without a marked link", () => {
    mount(false);
    fireEvent.click(screen.getByText("Backend Engineer"));
    expect(opened).not.toHaveBeenCalled();
  });
});
