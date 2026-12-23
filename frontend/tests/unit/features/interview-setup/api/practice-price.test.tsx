import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { usePracticePriceState } from "@/features/interview-setup/api/practice-price";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: mocks.get } }));

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  mocks.get.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

describe("usePracticePriceState", () => {
  it("reads the Candidate's own price, 0 included, and settles once it is known", async () => {
    mocks.get.mockResolvedValue({
      data: { success: true, data: { practice_coins: 0 } },
    });
    const { result } = renderHook(
      () => usePracticePriceState({ userId: "u1" }),
      { wrapper },
    );
    expect(result.current.settled).toBe(false);
    await waitFor(() =>
      expect(result.current).toEqual({ coins: 0, settled: true }),
    );
    expect(mocks.get).toHaveBeenCalledWith("/interviews/practice-price", {
      signal: expect.any(AbortSignal),
    });
  });

  it("keeps the default price when the read fails", async () => {
    mocks.get.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(
      () => usePracticePriceState({ userId: "u1" }),
      { wrapper },
    );
    await waitFor(() =>
      expect(result.current).toEqual({ coins: 5, settled: true }),
    );
  });

  it("refuses a negative price instead of showing it", async () => {
    mocks.get.mockResolvedValue({
      data: { success: true, data: { practice_coins: -1 } },
    });
    const { result } = renderHook(
      () => usePracticePriceState({ userId: "u1" }),
      { wrapper },
    );
    await waitFor(() =>
      expect(result.current).toEqual({ coins: 5, settled: true }),
    );
  });

  it("does not ask when the screen does not charge", () => {
    const { result } = renderHook(
      () => usePracticePriceState({ userId: "u1", enabled: false }),
      { wrapper },
    );
    expect(result.current.settled).toBe(true);
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
