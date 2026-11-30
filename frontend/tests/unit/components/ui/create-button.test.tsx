import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CreateButton } from "@/components/ui/create-button";

describe("CreateButton", () => {
  it("is a link named by its label when it has an href, with the rolled copy hidden", () => {
    render(<CreateButton href="/things/new" label="Create thing" />);
    const link = screen.getByRole("link", { name: "Create thing" });
    expect(link).toHaveAttribute("href", "/things/new");
    // The label appears twice for the roll, but only once to assistive technology.
    expect(screen.getAllByText("Create thing")).toHaveLength(2);
  });

  it("is a button that calls onClick without an href", () => {
    const onClick = vi.fn();
    render(<CreateButton label="Create thing" onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "Create thing" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("stays a disabled button, even with an href, and keeps its description", () => {
    const onClick = vi.fn();
    render(
      <CreateButton
        href="/things/new"
        disabled
        aria-describedby="why"
        label="Create thing"
        onClick={onClick}
      />,
    );
    const button = screen.getByRole("button", { name: "Create thing" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-describedby", "why");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
