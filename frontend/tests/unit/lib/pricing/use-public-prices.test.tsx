import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { defaultPublicPrices } from "@/lib/pricing/public-prices";
import {
  usePriceCopyValues,
  usePublicPrices,
  usePublicPricesState,
} from "@/lib/pricing/use-public-prices";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: mocks.get } }));

const live = {
  practice_coins: 7,
  interview_slot_coins: 2,
  avatar_slot_coins: 3,
  marketplace_min_coins: 10,
  marketplace_max_coins: 900,
};

// One client per test: a wrapper that built its own would lose the query every time it re-rendered.
let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  mocks.get.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

describe("usePublicPrices", () => {
  it("shows the default prices first, then the live ones", async () => {
    mocks.get.mockResolvedValue({ data: { success: true, data: live } });
    const { result } = renderHook(() => usePublicPrices(), { wrapper });
    expect(result.current).toEqual(defaultPublicPrices);
    await waitFor(() => expect(result.current).toEqual(live));
    expect(mocks.get).toHaveBeenCalledWith("/public/pricing", {
      signal: expect.any(AbortSignal),
    });
  });

  it("keeps the default prices when the read fails, and says it settled", async () => {
    mocks.get.mockRejectedValue(new Error("down"));
    const { result } = renderHook(() => usePublicPricesState(), { wrapper });
    expect(result.current.settled).toBe(false);
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.prices).toEqual(defaultPublicPrices);
  });

  it("refuses a response of the wrong shape instead of showing nonsense", async () => {
    mocks.get.mockResolvedValue({
      data: { success: true, data: { ...live, practice_coins: -1 } },
    });
    const { result } = renderHook(() => usePublicPricesState(), { wrapper });
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.prices).toEqual(defaultPublicPrices);
  });

  it("does not ask at all for a screen that does not charge", () => {
    const { result } = renderHook(
      () => usePublicPricesState({ enabled: false }),
      { wrapper },
    );
    expect(result.current.settled).toBe(true);
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("names the three prices the page copy fills in", async () => {
    mocks.get.mockResolvedValue({ data: { success: true, data: live } });
    const { result } = renderHook(() => usePriceCopyValues(), { wrapper });
    await waitFor(() =>
      expect(result.current).toEqual({
        practice: 7,
        interviewSlot: 2,
        avatarSlot: 3,
      }),
    );
  });
});
