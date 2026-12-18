import { renderHook, act } from "@testing-library/react";
import { it, expect, vi, afterEach } from "vitest";
import {
  useCameraLost,
  useDeviceReminder,
} from "@/features/interview/answer/use-device-reminder";
afterEach(() => vi.useRealTimers());
it("cancels transient camera loss and observes ended", () => {
  const track = Object.assign(new EventTarget(), {
    muted: false,
    readyState: "live",
  });
  const send = vi.fn(() => true);
  const history = new Set<string>();
  vi.useFakeTimers();
  renderHook(() => {
    const lost = useCameraLost(track as MediaStreamTrack);
    useDeviceReminder(lost ? "camera-lost" : null, true, history, send);
  });
  act(() => {
    track.muted = true;
    track.dispatchEvent(new Event("mute"));
  });
  act(() => vi.advanceTimersByTime(2999));
  act(() => {
    track.muted = false;
    track.dispatchEvent(new Event("unmute"));
  });
  act(() => vi.advanceTimersByTime(3000));
  expect(send).not.toHaveBeenCalled();
  act(() => {
    track.readyState = "ended";
    track.dispatchEvent(new Event("ended"));
  });
  act(() => vi.advanceTimersByTime(3000));
  expect(send).toHaveBeenCalledWith("camera-lost");
});
it("waits for an answer window and only reminds once until recovery", () => {
  vi.useFakeTimers();
  const send = vi.fn(() => true);
  const history = new Set<string>();
  const { rerender } = renderHook(
    (active: boolean) => useDeviceReminder("mic-off", active, history, send),
    { initialProps: false },
  );
  act(() => vi.advanceTimersByTime(4000));
  expect(send).not.toHaveBeenCalled();
  rerender(true);
  act(() => vi.advanceTimersByTime(3000));
  rerender(false);
  rerender(true);
  act(() => vi.advanceTimersByTime(5000));
  expect(send).toHaveBeenCalledTimes(1);
});
