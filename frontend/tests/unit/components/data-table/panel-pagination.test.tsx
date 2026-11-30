import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { PanelPagination } from "@/components/data-table/data-panel";

function mount(over: Partial<Parameters<typeof PanelPagination>[0]> = {}) {
  const onPageChange = vi.fn();
  renderWithIntl(
    <PanelPagination
      page={2}
      pageSize={20}
      total={100}
      disabled={false}
      label="Pagination"
      onPageChange={onPageChange}
      {...over}
    />,
  );
  return onPageChange;
}

describe("PanelPagination", () => {
  it("shows where the reader is and steps one page at a time", () => {
    const onPageChange = mount();
    expect(screen.getByText("21–40 of 100 · Page 2 of 5")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(onPageChange.mock.calls).toEqual([[1], [3]]);
  });

  it("jumps to a typed page and clears the field", () => {
    const onPageChange = mount();
    const input = screen.getByLabelText("Jump to page");
    fireEvent.change(input, { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(onPageChange).toHaveBeenCalledWith(5);
    expect(input).toHaveValue(null);
  });

  it.each(["0", "6", "2", "1.5", ""])("refuses to jump to %j", (value) => {
    const onPageChange = mount();
    fireEvent.change(screen.getByLabelText("Jump to page"), {
      target: { value },
    });
    expect(screen.getByRole("button", { name: "Go" })).toBeDisabled();
    fireEvent.submit(screen.getByRole("form", { name: "Go to page" }));
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it("offers no jump when there is a single page, and blocks everything while disabled", () => {
    mount({ page: 1, total: 5 });
    expect(screen.queryByLabelText("Jump to page")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
  });

  it("disables the controls while a request is in flight", () => {
    mount({ disabled: true });
    expect(screen.getByLabelText("Jump to page")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
  });
});
