import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { RotateButton } from "@/components/ui/rotate-button";

describe("RotateButton", () => {
  it("renders its label and calls onClick", () => {
    const onClick = vi.fn();
    render(<RotateButton label="Sync" onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "Sync" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("shows the busy label, is disabled and marked busy while busy", () => {
    const onClick = vi.fn();
    render(
      <RotateButton label="Sync" busyLabel="Syncing…" busy onClick={onClick} />,
    );
    const button = screen.getByRole("button", { name: "Syncing…" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(screen.queryByText("Sync")).not.toBeInTheDocument();
  });

  it("stays a plain button when disabled", () => {
    render(<RotateButton label="Sync" disabled />);
    expect(screen.getByRole("button", { name: "Sync" })).toBeDisabled();
  });
});
