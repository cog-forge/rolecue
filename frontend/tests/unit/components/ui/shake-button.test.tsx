import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ShakeButton } from "@/components/ui/shake-button";

describe("ShakeButton", () => {
  it("is a destructive button named by its label", () => {
    const onClick = vi.fn();
    render(<ShakeButton label="Delete" onClick={onClick} />);
    const button = screen.getByRole("button", { name: "Delete" });
    expect(button).toHaveAttribute("type", "button");
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("does nothing while disabled", () => {
    const onClick = vi.fn();
    render(<ShakeButton label="Deleting…" disabled onClick={onClick} />);
    const button = screen.getByRole("button", { name: "Deleting…" });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
