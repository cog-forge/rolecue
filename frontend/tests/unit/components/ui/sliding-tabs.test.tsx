import { expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SlidingTabs, type SlidingTab } from "@/components/ui/sliding-tabs";

// Panels swap without an exit animation, so a test sees one panel at a time.
vi.mock("motion/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("motion/react")>()),
  useReducedMotion: () => true,
}));

const tabs: SlidingTab[] = [
  { value: "one", label: "One", content: <p>First panel</p> },
  { value: "two", label: "Two", content: <p>Second panel</p> },
  {
    value: "three",
    label: "Three",
    content: <p>Third panel</p>,
    disabled: true,
  },
];

it("shows the first tab and only its panel", () => {
  render(<SlidingTabs aria-label="Steps" tabs={tabs} />);
  expect(screen.getByRole("tablist", { name: "Steps" })).toBeVisible();
  expect(screen.getByRole("tab", { name: "One" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(screen.getByText("First panel")).toBeVisible();
  expect(screen.queryByText("Second panel")).not.toBeInTheDocument();
});

it("moves to another tab and ties the panel to its trigger", () => {
  render(<SlidingTabs tabs={tabs} />);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Two" }));
  expect(screen.getByText("Second panel")).toBeVisible();
  expect(screen.queryByText("First panel")).not.toBeInTheDocument();
  const panel = screen.getByRole("tabpanel");
  const tab = screen.getByRole("tab", { name: "Two" });
  expect(panel).toHaveAttribute("aria-labelledby", tab.id);
  expect(tab).toHaveAttribute("aria-controls", panel.id);
});

it("moves with the arrow keys and skips a disabled tab", async () => {
  render(<SlidingTabs tabs={tabs} />);
  const first = screen.getByRole("tab", { name: "One" });
  first.focus();
  fireEvent.keyDown(first, { key: "ArrowRight" });
  await waitFor(() =>
    expect(screen.getByRole("tab", { name: "Two" })).toHaveFocus(),
  );
  expect(screen.getByRole("tab", { name: "Three" })).toBeDisabled();
});

it("can be driven from outside and reports changes", () => {
  const seen: string[] = [];
  function Controlled() {
    const [value, setValue] = useState("two");
    return (
      <SlidingTabs
        tabs={tabs}
        value={value}
        onValueChange={(next) => {
          seen.push(next);
          setValue(next);
        }}
      />
    );
  }
  render(<Controlled />);
  expect(screen.getByText("Second panel")).toBeVisible();
  fireEvent.mouseDown(screen.getByRole("tab", { name: "One" }));
  expect(seen).toEqual(["one"]);
  expect(screen.getByText("First panel")).toBeVisible();
});

it("draws a bare list when no tab has a panel", () => {
  const onChange = vi.fn();
  render(
    <SlidingTabs
      variant="pill"
      aria-label="Filter"
      tabs={[
        { value: "a", label: "A" },
        { value: "b", label: "B" },
      ]}
      onValueChange={onChange}
    />,
  );
  expect(screen.queryByRole("tabpanel")).not.toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "A" })).not.toHaveAttribute(
    "aria-controls",
  );
  fireEvent.mouseDown(screen.getByRole("tab", { name: "B" }));
  expect(onChange).toHaveBeenCalledWith("b");
});

it("shows the children as the panel of whichever tab is active", () => {
  render(
    <SlidingTabs
      variant="pill"
      tabs={[
        { value: "a", label: "A" },
        { value: "b", label: "B" },
      ]}
    >
      <p>Shared panel</p>
    </SlidingTabs>,
  );
  expect(screen.getByText("Shared panel")).toBeVisible();
  const panel = screen.getByRole("tabpanel");
  expect(panel).toHaveAttribute(
    "aria-labelledby",
    screen.getByRole("tab", { name: "A" }).id,
  );
  fireEvent.mouseDown(screen.getByRole("tab", { name: "B" }));
  expect(screen.getByRole("tabpanel")).toHaveAttribute(
    "aria-labelledby",
    screen.getByRole("tab", { name: "B" }).id,
  );
  expect(screen.getByText("Shared panel")).toBeVisible();
});
