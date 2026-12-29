import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

function Open({ position }: { position?: "popper" | "item-aligned" }) {
  return (
    <Select open value="a">
      <SelectTrigger aria-label="Choice">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position={position}>
        <SelectItem value="a">Alpha</SelectItem>
        <SelectItem value="b">Beta</SelectItem>
      </SelectContent>
    </Select>
  );
}

describe("SelectContent", () => {
  it("opens beside the trigger (popper) by default instead of covering it", () => {
    render(<Open />);
    const content = document.querySelector('[data-slot="select-content"]');
    expect(content).not.toBeNull();
    expect(content).toHaveAttribute("data-align-trigger", "false");
    expect(
      document.querySelector('[data-position="popper"]'),
    ).not.toBeNull();
    expect(screen.getAllByText("Alpha").length).toBeGreaterThan(0);
  });

  it("still lets a caller ask for the item-aligned layout", () => {
    // jsdom has no scrollIntoView, which the item-aligned layout calls on the selected item.
    Element.prototype.scrollIntoView = vi.fn();
    render(<Open position="item-aligned" />);
    const content = document.querySelector('[data-slot="select-content"]');
    expect(content).toHaveAttribute("data-align-trigger", "true");
  });
});
