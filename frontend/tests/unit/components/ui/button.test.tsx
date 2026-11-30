import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Button, buttonVariants } from "@/components/ui/button";

it("presses in, grows slightly on hover, and stays still for reduced motion", () => {
  render(<Button>Save</Button>);
  const classes = screen.getByRole("button", { name: "Save" }).className;
  // Only under motion-safe, so reduced motion keeps the colour change and drops the movement.
  expect(classes).toContain(
    "motion-safe:active:not-aria-[haspopup]:scale-[0.97]",
  );
  expect(classes).toContain("motion-safe:hover:not-disabled:scale-[1.02]");
  expect(classes).not.toContain("translate-y-px");
});

it("animates only what moves, inside the repo's motion tokens", () => {
  const classes = buttonVariants();
  expect(classes).toContain("duration-(--duration-fast)");
  expect(classes).toContain("ease-(--ease-smooth-out)");
  expect(classes).not.toContain("transition-all");
});

it("keeps every variant on the same feel", () => {
  for (const variant of [
    "default",
    "outline",
    "secondary",
    "ghost",
    "destructive",
  ] as const)
    expect(buttonVariants({ variant })).toContain(
      "motion-safe:hover:not-disabled:scale-[1.02]",
    );
});

it("leaves a disabled button inert", () => {
  render(<Button disabled>Save</Button>);
  const classes = screen.getByRole("button", { name: "Save" }).className;
  expect(classes).toContain("disabled:pointer-events-none");
  expect(classes).toContain("disabled:opacity-50");
});
