import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import { InterviewHub } from "@/features/interview-setup/components/interview-hub";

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

function renderHub(locale: "en" | "vi" = "en") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <InterviewHub />
    </QueryClientProvider>,
    { locale },
  );
}

describe("InterviewHub", () => {
  beforeEach(() => {
    mocks.get.mockReset();
  });

  it("shows a page description, primary action, and empty states with next steps", async () => {
    mocks.get.mockImplementation((url: string) => {
      if (url === "/interviews")
        return Promise.resolve({
          data: {
            success: true,
            data: { items: [], total: 0, page: 1, page_size: 100 },
          },
        });
      if (url === "/role-profiles")
        return Promise.resolve({
          data: {
            success: true,
            data: {
              items: [],
              pagination: { limit: 20, offset: 0, total: 0 },
            },
          },
        });
      return Promise.reject(new Error(`unexpected GET ${url}`));
    });

    renderHub("en");

    expect(
      screen.getByRole("heading", { level: 1, name: "Interviews" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Start a practice interview, pick up where you left off, or review recent sessions.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New interview" })).toHaveAttribute(
      "href",
      "/interviews/new/setup",
    );

    expect(
      await screen.findByRole("link", { name: "Add a Role Profile" }),
    ).toHaveAttribute("href", "/role-profiles/new");
    expect(
      await screen.findByRole("link", { name: "Start practicing" }),
    ).toHaveAttribute("href", "/interviews/new/setup");
  });
});
