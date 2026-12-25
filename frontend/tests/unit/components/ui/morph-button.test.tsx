import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Mic } from "lucide-react";
import { MorphButton } from "@/components/ui/morph-button";

function reduceMotion(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: reduce && query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}
afterEach(() => vi.unstubAllGlobals());

describe("MorphButton", () => {
  it("is a button named by its label and passes clicks through", () => {
    reduceMotion(false);
    const onClick = vi.fn();
    render(<MorphButton label="Test speech" icon={Mic} onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "Test speech" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("shows the busy label, says it is busy and ignores clicks while busy", async () => {
    reduceMotion(false);
    const onClick = vi.fn();
    const { rerender } = render(
      <MorphButton label="Start" busyLabel="Starting" onClick={onClick} />,
    );
    rerender(
      <MorphButton
        label="Start"
        busyLabel="Starting"
        phase="busy"
        onClick={onClick}
      />,
    );
    const button = await screen.findByRole("button", { name: "Starting" });
    expect(button).toHaveAttribute("aria-busy", "true");
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText("Start")).toBeNull());
  });

  it("shows the done label when done", async () => {
    reduceMotion(false);
    const { rerender } = render(
      <MorphButton label="Start" doneLabel="Opening" />,
    );
    rerender(<MorphButton label="Start" doneLabel="Opening" phase="done" />);
    expect(
      await screen.findByRole("button", { name: "Opening" }),
    ).toBeVisible();
  });

  it("keeps the label for an error and does not claim to be busy", () => {
    reduceMotion(false);
    render(<MorphButton label="Try again" phase="error" />);
    const button = screen.getByRole("button", { name: "Try again" });
    expect(button).not.toHaveAttribute("aria-busy");
    expect(button).toBeEnabled();
  });

  it("does not fire when disabled", () => {
    reduceMotion(false);
    const onClick = vi.fn();
    render(<MorphButton label="Start" disabled onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("changes state at once with reduced motion, with no leftover label", async () => {
    reduceMotion(true);
    const { rerender } = render(
      <MorphButton label="Start" doneLabel="Opening" />,
    );
    rerender(<MorphButton label="Start" doneLabel="Opening" phase="done" />);
    await waitFor(() => expect(screen.queryByText("Start")).toBeNull());
    expect(screen.getByRole("button", { name: "Opening" })).toBeVisible();
  });

  it("keeps the caller's class and type", () => {
    reduceMotion(false);
    render(<MorphButton label="Go" className="w-full" type="submit" />);
    const button = screen.getByRole("button", { name: "Go" });
    expect(button).toHaveClass("w-full");
    expect(button).toHaveAttribute("type", "submit");
  });

  it("does not stack the shared CSS press on top of its own spring", () => {
    reduceMotion(false);
    render(<MorphButton label="Go" />);
    const classes = screen.getByRole("button", { name: "Go" }).className;
    expect(classes).toContain("motion-safe:hover:not-disabled:scale-100");
    expect(classes).not.toContain("scale-[1.02]");
  });

  it("uses no gradient or glow, only the drop every primary button has", () => {
    reduceMotion(false);
    render(<MorphButton label="Go" />);
    const classes = screen.getByRole("button", { name: "Go" }).className;
    // The transition list may name box-shadow; a utility that paints one is what is banned, apart from
    // the solid key drop shared by primary buttons.
    expect(classes).not.toMatch(
      /(^|\s)[\w:-]*(bg-gradient|bg-linear|shadow-(?!pop\b|none\b)|drop-shadow|glow|backdrop-blur)/,
    );
  });
});
