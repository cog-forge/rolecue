import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSilenceNudge } from "@/features/interview/answer/use-silence-nudge";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup() {
  const onSilence = vi.fn();
  const hook = renderHook(
    (props: { counting: boolean; voice: boolean }) =>
      useSilenceNudge({ ...props, onSilence }),
    { initialProps: { counting: true, voice: false } },
  );
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  const set = (counting: boolean, voice = false) =>
    hook.rerender({ counting, voice });
  return { hook, onSilence, wait, set };
}

describe("useSilenceNudge", () => {
  it("fires after 15 seconds of silence", () => {
    const { onSilence, wait } = setup();
    wait(14_999);
    expect(onSilence).not.toHaveBeenCalled();
    wait(1);
    expect(onSilence).toHaveBeenCalledTimes(1);
  });

  it("counts again from zero when counting resumes", () => {
    const { onSilence, wait, set } = setup();
    wait(10_000);
    set(false);
    wait(60_000);
    set(true);
    wait(14_999);
    expect(onSilence).not.toHaveBeenCalled();
    wait(1);
    expect(onSilence).toHaveBeenCalledTimes(1);
  });

  it("restarts the count after a short sound without counting it as speaking", () => {
    const { hook, onSilence, wait, set } = setup();
    wait(10_000);
    set(true, true);
    wait(400);
    set(true);
    wait(14_999);
    expect(onSilence).not.toHaveBeenCalled();
    wait(1);
    expect(onSilence).toHaveBeenCalledTimes(1);
    expect(hook.result.current.spoken).toBe(false);
  });

  it("never fires once a second of voice was heard in total", () => {
    const { hook, onSilence, wait, set } = setup();
    set(true, true);
    wait(500);
    set(true);
    wait(100);
    set(true, true);
    wait(500);
    expect(hook.result.current.spoken).toBe(true);
    set(true);
    wait(60_000);
    expect(onSilence).not.toHaveBeenCalled();
  });

  it("ignores voice while not counting", () => {
    const { hook, wait, set } = setup();
    set(false, true);
    wait(5_000);
    expect(hook.result.current.spoken).toBe(false);
  });
});
