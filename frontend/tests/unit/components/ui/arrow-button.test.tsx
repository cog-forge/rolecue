import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ArrowButton } from "@/components/ui/arrow-button";

describe("ArrowButton", () => {
  it("is a link named by its label when it has an href, and the icons stay decorative", () => {
    render(<ArrowButton href="/go" label="Start interview" />);
    const link = screen.getByRole("link", { name: "Start interview" });
    expect(link).toHaveAttribute("href", "/go");
    expect(
      link.querySelectorAll("[aria-hidden='true']").length,
    ).toBeGreaterThan(0);
  });

  it("takes a name of its own when the screen must say which item it acts on", () => {
    render(
      <ArrowButton
        href="/go"
        label="Continue"
        aria-label="Continue Backend Engineer"
      />,
    );
    expect(
      screen.getByRole("link", { name: "Continue Backend Engineer" }),
    ).toBeInTheDocument();
  });

  it("is a button that calls onClick without an href", () => {
    const onClick = vi.fn();
    render(<ArrowButton label="Apply" onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("stays a disabled button, even with an href, and keeps its description", () => {
    render(
      <ArrowButton
        href="/go"
        disabled
        aria-describedby="why"
        label="Apply"
        onClick={() => {}}
      />,
    );
    const button = screen.getByRole("button", { name: "Apply" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-describedby", "why");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
