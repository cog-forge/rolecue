import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  parseJobMemory,
  useJobMemory,
} from "@/features/job-board/lib/job-memory";

const id = (n: number) =>
  `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`;

beforeEach(() => window.localStorage.clear());

describe("job memory", () => {
  it("keeps saved jobs newest first and apart for each user", () => {
    const { result } = renderHook(() => useJobMemory("a"));
    act(() => result.current.toggleSaved(id(1)));
    act(() => result.current.toggleSaved(id(2)));
    expect(result.current.memory.saved).toEqual([id(2), id(1)]);
    act(() => result.current.toggleSaved(id(2)));
    expect(result.current.memory.saved).toEqual([id(1)]);
    expect(renderHook(() => useJobMemory("b")).result.current.memory).toEqual({
      saved: [],
      viewed: [],
    });
  });

  it("starts empty when what is stored cannot be read", () => {
    for (const raw of [null, "", "nonsense", "[]", '{"saved":["x"]}'])
      expect(parseJobMemory(raw)).toEqual({ saved: [], viewed: [] });
  });
});
