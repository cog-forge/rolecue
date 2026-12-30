import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RoleProfileDetail } from "@/features/role-profile/components/role-profile-detail";
import { IntlWrapper } from "@tests/helpers/intl";

const id = "22222222-2222-4222-8222-222222222222";
const profile = {
  id,
  title: "Backend Engineer",
  seniorityLevel: "mid",
  createdAt: "2026-12-01T00:00:00Z",
  requirements: [],
  documentId: null,
};
const api = vi.hoisted(() => ({ getRoleProfile: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => ({ id: "candidate-1" }),
}));
vi.mock("@/features/role-profile/api/requests", async (load) => ({
  ...(await load<object>()),
  getRoleProfile: api.getRoleProfile,
}));
vi.mock("@/features/role-profile/components/role-review-form", () => ({
  RoleReviewForm: () => <p>Review form</p>,
}));
vi.mock("@/features/role-profile/components/original-role-document", () => ({
  OriginalRoleDocument: () => null,
}));

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => vi.useRealTimers());

it("follows the analysis by itself, with no button to refresh the status", async () => {
  api.getRoleProfile
    .mockResolvedValueOnce({ ...profile, status: "analyzing" })
    .mockResolvedValue({ ...profile, status: "review" });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <IntlWrapper locale="en">
        <RoleProfileDetail id={id} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
  expect(screen.queryByText("Analyzing")).toBeNull();
  expect(screen.queryByText("Review form")).toBeNull();
  expect(screen.queryByRole("button", { name: /refresh/i })).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(4_100));
  expect(await screen.findByText("Review form")).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  expect(api.getRoleProfile).toHaveBeenCalledTimes(2);
});
