import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import { RequirementsStep } from "@/features/interview-setup/components/requirements-step";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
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

const profileId = "22222222-2222-4222-8222-222222222222";

function renderStep() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <RequirementsStep roleProfileId={profileId} />
    </QueryClientProvider>,
  );
}

describe("RequirementsStep", () => {
  beforeEach(() => {
    mocks.get.mockReset();
  });

  it("shows an empty state with a single Edit requirements action when a draft has no requirements", async () => {
    mocks.get.mockResolvedValue({
      data: {
        success: true,
        data: {
          id: profileId,
          title: "Backend Engineer",
          rawText: "JD",
          hasOriginalDocument: false,
          seniorityLevel: "mid",
          requirements: [],
          refinementNote: "",
          status: "review",
          createdAt: "2026-10-10T00:00:00Z",
        },
      },
    });

    renderStep();

    expect(
      await screen.findByText("This Role Profile has no requirements yet."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Confirm this Role Profile before you continue to setup.",
      ),
    ).toBeInTheDocument();
    const editLinks = screen.getAllByRole("link", {
      name: "Edit requirements",
    });
    expect(editLinks).toHaveLength(1);
    expect(editLinks[0]).toHaveAttribute(
      "href",
      `/role-profiles/${profileId}?from=practice`,
    );
  });

  it("offers retry when loading the Role Profile fails", async () => {
    mocks.get.mockRejectedValueOnce(new Error("network"));
    mocks.get.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          id: profileId,
          title: "Backend Engineer",
          rawText: "JD",
          hasOriginalDocument: false,
          seniorityLevel: "mid",
          requirements: [
            {
              name: "Go",
              target: "Proficient",
              kind: "skill",
              category: "programming_language",
              type: "required",
              evidenceText: null,
            },
          ],
          refinementNote: "",
          status: "confirmed",
          createdAt: "2026-10-10T00:00:00Z",
        },
      },
    });

    renderStep();

    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Go")).toBeInTheDocument();
  });
});
