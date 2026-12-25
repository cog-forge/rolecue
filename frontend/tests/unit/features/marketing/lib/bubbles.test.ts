import { expect, it } from "vitest";
import { makeBubbles, moveBubble } from "@/features/marketing/lib/bubbles";

it("spreads the bubbles over the screen", () => {
  const values = [0.5, 0.25, 0, 1];
  let next = 0;
  const [bubble] = makeBubbles(1, 1000, 800, () => values[next++]);
  expect(bubble).toEqual({ x: 500, y: 200, radius: 1.5, speed: 1.3 });
});

it("rises, and faster while the page dives", () => {
  const slow = { x: 0, y: 500, radius: 5, speed: 1 };
  const fast = { ...slow };
  moveBubble(slow, 0, 0, 800);
  moveBubble(fast, 0, 0.5, 800);
  expect(slow.y).toBeLessThan(500);
  expect(fast.y).toBeLessThan(slow.y);
});

it("comes back at the other edge", () => {
  const up = { x: 0, y: -30, radius: 2, speed: 1 };
  moveBubble(up, 0, 0, 800);
  expect(up.y).toBe(820);
  const down = { x: 0, y: 839, radius: 10, speed: 0.3 };
  moveBubble(down, 0, -1, 800);
  expect(down.y).toBe(-20);
});
