import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useRoomFarewell } from "@/features/interview/session/room-farewell";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});
const end = { completed: true, live: true, ready: true, reduced: false };
function mount(props = end) {
  return renderHook((p) => useRoomFarewell(p), { initialProps: props });
}
function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}
it("holds a live ending through the wave and fade even when the report is ready", () => {
  const { result, rerender } = mount({ ...end, completed: false });
  expect(result.current.active).toBe(false);
  rerender(end);
  advance(4000);
  expect(result.current.active).toBe(true);
  advance(500);
  expect(result.current.fading).toBe(true);
  advance(300);
  expect(result.current.active).toBe(false);
});
it("skips immediately and never restarts", () => {
  const { result, rerender } = mount();
  act(() => result.current.skip());
  rerender({ ...end, completed: false });
  rerender(end);
  expect(result.current.active).toBe(false);
});
it.each([
  ["reconnect or leave", { live: false }],
  ["asset error", { ready: false }],
  ["reduced motion", { reduced: true }],
] as const)("does not wait on %s", (_, override) => {
  const { result, rerender } = mount({ ...end, ...override });
  expect(result.current.active).toBe(false);
  rerender(end);
  expect(result.current.active).toBe(false);
});
it("ends on loss of the canvas", () => {
  const { result, rerender } = mount();
  rerender({ ...end, ready: false });
  expect(result.current.active).toBe(false);
});
