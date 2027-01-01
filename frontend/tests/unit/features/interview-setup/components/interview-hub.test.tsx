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

  it("shows the primary action and empty states with next steps", async () => {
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

  it("finds a confirmed Role Profile that sits beyond the newest page of drafts", async () => {
    const summary = (n: number, status: string) => ({
      id: `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`,
      title: n === 150 ? "Older confirmed role" : `Draft ${n}`,
      seniorityLevel: null,
      status,
      createdAt: "2026-10-12T08:00:00Z",
    });
    mocks.get.mockImplementation(
      (url: string, options?: { params?: { offset?: number } }) => {
        if (url === "/interviews")
          return Promise.resolve({
            data: {
              success: true,
              data: { items: [], total: 0, page: 1, page_size: 100 },
            },
          });
        if (url === "/role-profiles") {
          const offset = options?.params?.offset ?? 0;
          const items =
            offset === 0
              ? Array.from({ length: 100 }, (_, n) => summary(n, "draft"))
              : [summary(150, "confirmed")];
          return Promise.resolve({
            data: {
              success: true,
              data: { items, pagination: { limit: 100, offset, total: 101 } },
            },
          });
        }
        return Promise.reject(new Error(`unexpected GET ${url}`));
      },
    );

    renderHub("en");

    expect(await screen.findByText("Older confirmed role")).toBeInTheDocument();
  });

  it("offers in Quick start the newest confirmed Role Profile that has practice questions", async () => {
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
              items: [
                {
                  id: "33333333-3333-4333-8333-000000000001",
                  title: "Backend Engineer",
                  seniorityLevel: "junior",
                  status: "confirmed",
                  createdAt: "2026-10-12T08:00:00Z",
                },
                {
                  id: "33333333-3333-4333-8333-000000000002",
                  title: "Platform Engineer",
                  seniorityLevel: "senior",
                  status: "confirmed",
                  createdAt: "2026-10-11T08:00:00Z",
                },
              ],
              pagination: { limit: 20, offset: 0, total: 2 },
            },
          },
        });
      if (url.startsWith("/interview-setups/practice/"))
        return Promise.resolve({
          data: {
            success: true,
            data: {
              mode: "practice",
              target_title: "x",
              avatar: null,
              voice: null,
              environment: null,
              saved: false,
              ready: false,
              blockers: url.endsWith("001")
                ? [{ code: "question_bank_not_ready" }]
                : [],
            },
          },
        });
      return Promise.reject(new Error(`unexpected GET ${url}`));
    });

    renderHub("en");

    expect(
      await screen.findByRole("heading", { name: "Platform Engineer" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Backend Engineer")).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: /^Start interview:/ }),
    ).toHaveLength(1);
  });
});
