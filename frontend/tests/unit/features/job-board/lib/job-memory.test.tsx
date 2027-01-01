import { act, renderHook as render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import candidate from "@/lib/i18n/messages/en/candidate.json";
import { beforeEach, describe, expect, it } from "vitest";
import {
  parseJobMemory,
  useJobMemory,
} from "@/features/job-board/lib/job-memory";

const id = (n: number) =>
  `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`;

beforeEach(() => window.localStorage.clear());

const wrapper = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="en" messages={{ candidate }}>
    {children}
  </NextIntlClientProvider>
);
const renderHook = <T,>(hook: () => T) => render(hook, { wrapper });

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
    });
  });

  it("keeps the oldest saved job when the list is full", () => {
    const { result } = renderHook(() => useJobMemory("full"));
    for (let n = 1; n <= 51; n++) act(() => result.current.toggleSaved(id(n)));
    expect(result.current.memory.saved).toHaveLength(50);
    expect(result.current.memory.saved).toContain(id(1));
  });

  it("starts empty when what is stored cannot be read", () => {
    for (const raw of [null, "", "nonsense", "[]", '{"saved":["x"]}'])
      expect(parseJobMemory(raw)).toEqual({ saved: [] });
  });
});
