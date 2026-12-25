import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CandidateGoalInsightsPanel } from "@/features/analytics/components/candidate-goal-insights-panel";
import type { CandidateRoleInsights } from "@/features/analytics/api/analytics";
import { renderWithIntl } from "@tests/helpers/intl";

const api = vi.hoisted(() => ({
  getCandidateRoleInsights: vi.fn(),
  upsertCandidateGoal: vi.fn(),
  deleteCandidateGoal: vi.fn(),
}));
vi.mock("@/features/analytics/api/analytics", () => api);

const insights = {
  role_profile_id: "profile-1",
  role_profile_title: "Backend Engineer",
  tier: 1,
  completed_sessions: 4,
  voice_turn_count: 12,
  goal: {
    weekly_sessions_target: 3,
    target_score: 75,
    target_date: null,
    priority_item_ids: [],
  },
  pacing: {
    status: "at_risk",
    sessions_this_week: 1,
    weekly_target: 3,
    achieved_topics: 1,
    total_topics: 4,
    latest_avg_score: 61.2,
    target_score: 75,
    readiness_percent: 48,
  },
  topic_gaps: [{ item_id: "topic-1", title: "HTTP API design" }],
  difficulty_breakdown: [
    { difficulty: "easy", avg_score: 58, question_count: 16, skip_rate: 0.06 },
  ],
  question_types: [],
  metric_trend: [],
  turn_scatter: [],
  recommendations: [
    {
      code: "focus_weak_topic",
      severity: "action",
      title: "Focus next on HTTP API design",
      detail: "Topic averages 33/100.",
      action_type: "focus_topic",
      focus_item_id: "topic-1",
    },
    {
      code: "weak_signal_pattern",
      severity: "warning",
      title: "Strengthen core fundamentals before raising difficulty",
      detail: "3 questions received weak signals.",
      action_type: "start_practice",
    },
    {
      code: "a_new_code",
      severity: "info",
      title: "Something the page does not know yet",
      detail: "",
      action_type: "review_strategy",
    },
  ],
} as unknown as CandidateRoleInsights;

function mount(locale: "en" | "vi" = "en") {
  renderWithIntl(
    <QueryClientProvider client={new QueryClient()}>
      <CandidateGoalInsightsPanel roleProfileId="profile-1" />
    </QueryClientProvider>,
    { locale },
  );
}

describe("CandidateGoalInsightsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.getCandidateRoleInsights.mockResolvedValue(insights);
    api.upsertCandidateGoal.mockResolvedValue(insights.goal);
  });

  it("says the goal, the pace and the next steps in Vietnamese", async () => {
    mount("vi");
    const panel = await screen.findByRole("region", {
      name: "Mục tiêu luyện tập",
    });
    expect(within(panel).getByText("Hơi chậm")).toBeInTheDocument();
    expect(within(panel).getByText("Ôn lại phần nền tảng")).toBeInTheDocument();
    expect(
      within(panel).queryByText(/weak signals|Strengthen core/),
    ).toBeNull();
  });

  it("links the weak topic to its place on the roadmap and keeps unknown advice readable", async () => {
    mount();
    const topic = (await screen.findByText("HTTP API design")).closest("li")!;
    expect(
      within(topic).getByRole("link", { name: "Practise" }),
    ).toHaveAttribute("href", "/role-profiles/profile-1/roadmap?focus=topic-1");
    expect(
      screen.getByText("Something the page does not know yet"),
    ).toBeInTheDocument();
  });

  it("keeps the scores folded until they are asked for", async () => {
    mount();
    const toggle = await screen.findByRole("button", {
      name: "Scores in detail",
    });
    expect(screen.queryByText("By difficulty")).toBeNull();
    fireEvent.click(toggle);
    expect(await screen.findByText("By difficulty")).toBeInTheDocument();
    expect(
      screen.getByRole("progressbar", { name: "Easy" }),
    ).toBeInTheDocument();
  });

  it("saves the goal from the form", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Edit goal" }));
    fireEvent.change(screen.getByLabelText("Target score"), {
      target: { value: "85" },
    });
    fireEvent.click(screen.getByRole("button", { name: "HTTP API design" }));
    fireEvent.click(screen.getByRole("button", { name: "Save goal" }));
    await waitFor(() =>
      expect(api.upsertCandidateGoal).toHaveBeenCalledWith("profile-1", {
        weekly_sessions_target: 3,
        target_score: 85,
        target_date: null,
        priority_item_ids: ["topic-1"],
      }),
    );
  });
});
