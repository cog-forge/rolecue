import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import type { AnswerRecorderSnapshot } from "@/features/interview/answer/answer-recorder";
import { useLiveCaption } from "@/features/interview/answer/use-live-caption";
import { FakeRecognition } from "./fake-recognition";

type Props = { status: AnswerRecorderSnapshot["status"]; held: boolean };
function setup(initial: Props = { status: "idle", held: false }) {
  return renderHook(
    ({ status, held }: Props) =>
      useLiveCaption(status, held, { Recognition: FakeRecognition }),
    { initialProps: initial },
  );
}

beforeEach(() => {
  FakeRecognition.instances = [];
});

it("starts with a recording and stops when it ends", () => {
  const { result, rerender } = setup();
  expect(FakeRecognition.instances).toHaveLength(0);
  rerender({ status: "recording", held: false });
  expect(result.current.listening).toBe(true);
  act(() => FakeRecognition.last()!.emit(["I build", false]));
  expect(result.current.text).toBe("I build");
  rerender({ status: "idle", held: false });
  expect(FakeRecognition.last()!.stopped).toBe(1);
  act(() => FakeRecognition.last()!.end());
  expect(result.current).toMatchObject({ listening: false, text: "I build" });
});

it("stops while the recording is held", () => {
  const { result, rerender } = setup({ status: "recording", held: false });
  act(() => FakeRecognition.last()!.emit(["I build", true]));
  rerender({ status: "paused", held: true });
  act(() => FakeRecognition.last()!.end());
  expect(result.current.listening).toBe(false);
  expect(FakeRecognition.instances).toHaveLength(1);
  // A held recording can still report "recording" until its pause lands.
  rerender({ status: "recording", held: true });
  expect(FakeRecognition.instances).toHaveLength(1);
  rerender({ status: "recording", held: false });
  expect(FakeRecognition.instances).toHaveLength(2);
  act(() => FakeRecognition.last()!.emit(["APIs", false]));
  expect(result.current).toMatchObject({
    listening: true,
    text: "I build APIs",
  });
});

it("starts a fresh caption for each take", () => {
  const { result, rerender } = setup({ status: "recording", held: false });
  act(() => FakeRecognition.last()!.emit(["I build", true]));
  rerender({ status: "idle", held: false });
  act(() => FakeRecognition.last()!.end());
  expect(result.current.text).toBe("I build");
  rerender({ status: "recording", held: false });
  expect(result.current.text).toBe("");
  act(() => FakeRecognition.last()!.emit(["In Go", false]));
  expect(result.current.text).toBe("In Go");
});

it("disposes on unmount", () => {
  const { unmount } = setup({ status: "recording", held: false });
  const recognition = FakeRecognition.last()!;
  unmount();
  expect(recognition.aborted).toBe(1);
});
