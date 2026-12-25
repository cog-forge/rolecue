import { useState } from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@tests/helpers/intl";
import {
  FilterBar,
  FilterMenu,
  FilterSelect,
  SEARCH_DELAY_MS,
  useTypedFilter,
} from "@/components/data-table/filter-bar";
import { StepBar } from "@/components/ui/step-bar";

const levels = [
  { value: "all", label: "All levels" },
  { value: "senior", label: "Senior" },
] as const;

describe("FilterSelect", () => {
  it("offers a way out only while the filter is in force", () => {
    const change = vi.fn();
    const props = {
      label: "Level",
      rest: "all" as const,
      options: levels,
      onChange: change,
    };
    const { rerender } = renderWithIntl(
      <FilterSelect<"all" | "senior"> {...props} value="all" />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    rerender(<FilterSelect<"all" | "senior"> {...props} value="senior" />);
    fireEvent.click(
      screen.getByRole("button", { name: "Remove filter: Senior" }),
    );
    expect(change).toHaveBeenCalledWith("all");
  });
});

describe("FilterMenu", () => {
  it("names every choice for a screen reader and clears them together", () => {
    const change = vi.fn();
    renderWithIntl(
      <FilterMenu
        label="Status"
        values={["b", "c"]}
        options={[
          { value: "a", label: "Applied" },
          { value: "b", label: "Invited" },
          { value: "c", label: "Closed" },
        ]}
        onChange={change}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Status: Invited, Closed" }),
    ).toHaveTextContent("Invited+1");
    fireEvent.click(
      screen.getByRole("button", { name: "Remove filter: Status" }),
    );
    expect(change).toHaveBeenCalledWith([]);
  });
});

describe("useTypedFilter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const applied = vi.fn();
  function Harness() {
    const [value, setValue] = useState("");
    const [text, setText] = useTypedFilter(value, (next) => {
      applied(next);
      setValue(next);
    });
    return (
      <FilterBar
        label="Find"
        search={{ value: text, onChange: setText, label: "Name" }}
        count="3 names"
        onClear={value ? () => setValue("") : undefined}
      />
    );
  }

  it("waits for the typing to rest, keeps the field as typed, and follows an outside change", () => {
    renderWithIntl(<Harness />);
    const field = screen.getByRole("searchbox", { name: "Name" });
    fireEvent.change(field, { target: { value: "li" } });
    fireEvent.change(field, { target: { value: "linh " } });
    act(() => vi.advanceTimersByTime(SEARCH_DELAY_MS - 1));
    expect(applied).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(applied.mock.calls).toEqual([["linh"]]);
    expect(field).toHaveValue("linh ");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(field).toHaveValue("");
  });
});

describe("StepBar", () => {
  it("links a finished step back, and says where each step stands", () => {
    renderWithIntl(
      <StepBar
        label="Progress"
        steps={[
          { id: "a", label: "Add", state: "done", href: "/add" },
          { id: "b", label: "Check", state: "current" },
          { id: "c", label: "Send", state: "upcoming", detail: "Check first." },
        ]}
      />,
    );
    expect(screen.getByRole("navigation", { name: "Progress" })).toBeVisible();
    expect(
      screen.getByRole("link", { name: /Add\s*\(done\)/ }),
    ).toHaveAttribute("href", "/add");
    const steps = screen.getAllByRole("listitem");
    expect(steps[1]).toHaveAttribute("aria-current", "step");
    expect(steps[2]).toHaveTextContent("Send Check first.");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });
});
