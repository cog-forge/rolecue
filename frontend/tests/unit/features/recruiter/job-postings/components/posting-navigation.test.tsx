import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useContext } from "react";
import {
  PostingNavigation,
  PostingNavigationContext,
} from "@/features/recruiter/job-postings/components/posting-navigation";

const postingId = "33333333-3333-4333-8333-333333333333";
const mocks = vi.hoisted(() => ({ push: vi.fn(), prefetch: vi.fn() }));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: vi.fn().mockRejectedValue(new Error("no data")) },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => ({ id: "11111111-1111-4111-8111-111111111111" }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => `/recruiter/job-postings/${postingId}`,
  useRouter: () => mocks,
}));

function Go() {
  const navigation = useContext(PostingNavigationContext);
  return (
    <button
      onClick={() =>
        navigation?.navigate(`/recruiter/job-postings/${postingId}/questions`)
      }
    >
      Go
    </button>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "startViewTransition");
});

describe("PostingNavigation", () => {
  it("does not report a page transition that was skipped", async () => {
    const reported: unknown[] = [];
    const report = (reason: unknown) => reported.push(reason);
    process.on("unhandledRejection", report);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const started = vi.fn((update: () => Promise<void>) => {
      void update();
      const skipped = () =>
        Promise.reject(
          new DOMException("Transition was skipped", "AbortError"),
        );
      return {
        ready: skipped(),
        updateCallbackDone: skipped(),
        finished: skipped(),
        skipTransition: vi.fn(),
      };
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: started,
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PostingNavigation postingId={postingId}>
          <Go />
        </PostingNavigation>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    await waitFor(() => expect(started).toHaveBeenCalled());
    // Node reports an unhandled rejection only after the current turn.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    process.off("unhandledRejection", report);
    expect(reported).toEqual([]);
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });
});
