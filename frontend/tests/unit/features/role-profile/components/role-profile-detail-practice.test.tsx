import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { RoleProfileDetail } from "@/features/role-profile/components/role-profile-detail";
import { IntlWrapper } from "@tests/helpers/intl";

const mocks = vi.hoisted(() => ({ push: vi.fn() }));
const id = "22222222-2222-4222-8222-222222222222";
const profile = {
  id,
  title: "Backend Engineer",
  seniorityLevel: "mid",
  status: "review",
  createdAt: "2026-12-01T00:00:00Z",
  requirements: [],
  documentId: null,
};
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => ({ id: "candidate-1" }),
}));
vi.mock("@/features/role-profile/api/requests", async (load) => ({
  ...(await load<object>()),
  getRoleProfile: async () => profile,
  saveRoleProfile: async () => profile,
}));
vi.mock("@/features/role-profile/api/confirmation", () => ({
  confirmRoleProfile: async () => ({ ...profile, status: "confirmed" }),
}));
vi.mock("@/features/role-profile/components/role-review-form", () => ({
  RoleReviewForm: ({
    onConfirm,
  }: {
    onConfirm: (values: object) => Promise<unknown>;
  }) => <button onClick={() => void onConfirm({})}>Confirm role</button>,
}));
vi.mock("@/features/role-profile/components/original-role-document", () => ({
  OriginalRoleDocument: () => null,
}));

async function confirm(forPractice: boolean) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <IntlWrapper locale="en">
        <RoleProfileDetail id={id} forPractice={forPractice} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Confirm role" }),
  );
  await waitFor(() => expect(mocks.push).toHaveBeenCalledOnce());
}

beforeEach(() => mocks.push.mockReset());

it("returns to the practice wizard's interviewer step after confirming from it", async () => {
  await confirm(true);
  expect(mocks.push).toHaveBeenCalledWith(
    `/interviews/new/interviewer?roleProfileId=${id}`,
  );
});

it("opens the roadmap after confirming from the Role Profile library", async () => {
  await confirm(false);
  expect(mocks.push).toHaveBeenCalledWith(`/role-profiles/${id}/roadmap`);
});
