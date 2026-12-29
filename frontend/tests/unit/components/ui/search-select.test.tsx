import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { SearchSelect } from "@/components/ui/search-select";

const options = [
  { value: "id-ava", label: "Ava" },
  { value: "id-amber", label: "Amber" },
  { value: "id-brian", label: "Brian" },
];

function Harness({ initial }: { initial?: string }) {
  const [value, setValue] = useState<string | undefined>(initial);
  return (
    <>
      <label htmlFor="voice">Voice</label>
      <SearchSelect
        id="voice"
        value={value}
        onChange={setValue}
        options={options}
        placeholder="Choose a voice"
        searchPlaceholder="Search…"
        emptyText="No match."
      />
    </>
  );
}

describe("SearchSelect", () => {
  // cmdk scrolls the active option into view; jsdom has no layout.
  beforeAll(() => {
    Element.prototype.scrollIntoView = () => {};
  });

  it("shows the placeholder until something is chosen", () => {
    render(<Harness />);
    expect(screen.getByRole("combobox", { name: "Voice" })).toHaveTextContent(
      "Choose a voice",
    );
  });

  it("narrows the list as you type and picks the clicked option", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("combobox", { name: "Voice" }));
    expect(screen.getAllByRole("option")).toHaveLength(3);
    fireEvent.change(screen.getByPlaceholderText("Search…"), {
      target: { value: "am" },
    });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.click(screen.getByRole("option", { name: "Amber" }));
    expect(screen.getByRole("combobox", { name: "Voice" })).toHaveTextContent(
      "Amber",
    );
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("says so when nothing matches, and does not match on the IDs", () => {
    render(<Harness initial="id-brian" />);
    fireEvent.click(screen.getByRole("combobox", { name: "Voice" }));
    fireEvent.change(screen.getByPlaceholderText("Search…"), {
      target: { value: "id-" },
    });
    expect(screen.queryByRole("option")).toBeNull();
    expect(screen.getByText("No match.")).toBeInTheDocument();
  });

  it("keeps the combobox trigger stationary without hover or press scaling", () => {
    render(<Harness />);
    const trigger = screen.getByRole("combobox", { name: "Voice" });
    expect(trigger.className).toContain(
      "motion-safe:hover:not-disabled:scale-100",
    );
    expect(trigger.className).not.toContain("scale-[1.02]");
    expect(trigger.className).not.toContain("scale-[0.97]");
  });
});
