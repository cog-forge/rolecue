import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import { InterviewReadiness } from "@/features/interview-setup/components/interview-readiness";
import { profileId } from "../saved-setup-fixtures";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  push: vi.fn(),
  user: {
    id: "11111111-1111-4111-8111-111111111111",
    full_name: "Cam Candidate",
    email: "cam@example.com",
    role: "candidate" as const,
    email_verified: true,
    is_locked: false,
    image: null,
  },
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: { get: mocks.get },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
  useSearchParams: () => new URLSearchParams(),
}));

const confirmedProfile = {
  data: {
    success: true,
    data: {
      id: profileId,
      title: "Backend Engineer",
      rawText: "JD",
      hasOriginalDocument: false,
      seniorityLevel: "senior",
      requirements: [],
      refinementNote: "",
      status: "confirmed",
      createdAt: "2026-10-10T00:00:00Z",
    },
  },
};

function renderReadiness() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <InterviewReadiness roleProfileId={profileId} />
    </QueryClientProvider>,
  );
}

describe("InterviewReadiness error handling and WCAG 2.5.3", () => {
  beforeEach(() => {
    mocks.get.mockReset();
  });

  it("shows an error for the room summary instead of an infinite skeleton when saved setup fails", async () => {
    mocks.get.mockImplementation((url: string) => {
      if (url === `/role-profiles/${profileId}`)
        return Promise.resolve(confirmedProfile);
      if (url === "/interviews")
        return Promise.resolve({
          data: {
            success: true,
            data: { items: [], total: 0, page: 1, page_size: 100 },
          },
        });
      if (url === `/interview-setups/practice/${profileId}`)
        return Promise.reject(new Error("setup unavailable"));
      return Promise.reject(new Error(`unexpected GET ${url}`));
    });

    renderReadiness();

    expect(
      await screen.findByText("We couldn't load this room."),
    ).toBeInTheDocument();
    const editLink = screen.getByRole("link", { name: "Edit interviewer" });
    expect(editLink).toHaveTextContent("Edit");
  });

  it("offers retry when loading the Role Profile fails with a transient error", async () => {
    let fail = true;
    mocks.get.mockImplementation((url: string) => {
      if (url === `/role-profiles/${profileId}`)
        return fail
          ? Promise.reject(new Error("network"))
          : Promise.resolve(confirmedProfile);
      if (url === "/interviews")
        return Promise.resolve({
          data: {
            success: true,
            data: { items: [], total: 0, page: 1, page_size: 100 },
          },
        });
      if (url === `/interview-setups/practice/${profileId}`)
        return Promise.reject(new Error("setup unavailable"));
      return Promise.reject(new Error(`unexpected GET ${url}`));
    });

    renderReadiness();

    const retry = await screen.findByRole("button", { name: "Try again" });
    fail = false;
    fireEvent.click(retry);
    expect(await screen.findByText("Backend Engineer")).toBeInTheDocument();
  });
});
