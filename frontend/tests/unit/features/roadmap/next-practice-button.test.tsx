import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextPractice } from "@/features/roadmap/components/next-practice";
import { renderWithIntl } from "@tests/helpers/intl";

const api = vi.hoisted(() => ({ session: vi.fn(), roadmap: vi.fn() }));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => ({ id: "candidate-1" }),
}));
vi.mock("@/features/interview-setup/api/start-session", () => ({
  getInterviewSession: api.session,
}));
vi.mock("@/features/roadmap/api/roadmap", async (load) => ({
  ...(await load<object>()),
  getRoadmap: api.roadmap,
}));

const topic = (id: string, score: number, learning_status: string) => ({
  id,
  position: 0,
  title: id,
  score,
  evidence_question_count: 5,
  learning_status,
});
function mount() {
  renderWithIntl(
    <QueryClientProvider client={new QueryClient()}>
      <NextPractice sessionId="session-1" />
    </QueryClientProvider>,
  );
}

describe("the way on from a report", () => {
  beforeEach(() => {
    api.session.mockResolvedValue({ type: "practice", role_profile_id: "p1" });
  });

  it("starts the weakest topic that is not achieved yet", async () => {
    api.roadmap.mockResolvedValue({
      generation_status: "ready",
      window_size: 5,
      items: [
        topic("Transactions", 97, "achieved"),
        topic("Observability", 54, "in_progress"),
        topic("HTTP API design", 32, "in_progress"),
      ],
    });
    mount();
    expect(
      await screen.findByRole("link", { name: "Practice this topic" }),
    ).toHaveAttribute(
      "href",
      expect.stringMatching(/roleProfileId=p1&focusItemId=HTTP/),
    );
    expect(screen.getByText("HTTP API design")).toBeInTheDocument();
  });

  it("offers general practice when the roadmap cannot be read", async () => {
    api.roadmap.mockRejectedValue(new Error("offline"));
    mount();
    expect(
      await screen.findByRole("link", { name: "Practice generally" }),
    ).toHaveAttribute("href", expect.stringContaining("roleProfileId=p1"));
  });
});
