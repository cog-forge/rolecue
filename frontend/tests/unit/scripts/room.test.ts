import { expect, it } from "vitest";
import { slowWindow } from "@/components/avatar-viewer/rooms/quality";
import { summarize } from "../../../scripts/bench/stats";
it("counts slow frames and weights FPS by elapsed time", () => {
  expect(summarize([40, 10, 10, 20])).toMatchObject({
    fps: 50,
    p50: 10,
    p95: 40,
    overBudget: 2,
  });
});
it("requires sustained slow frames and resets on tab stalls", () => {
  const check = slowWindow();
  for (let i = 0; i < 120; i++) expect(check(1 / 30)).toBe(false);
  expect(check(1)).toBe(false);
  for (let i = 0; i < 360; i++) expect(check(1 / 60)).toBe(false);
  expect(Array.from({ length: 190 }, () => check(1 / 30))).toContain(true);
});
