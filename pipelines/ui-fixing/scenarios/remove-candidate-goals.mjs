// Role profile detail: remove CandidateGoalInsightsPanel (Goals section for candidate).
import { candidate, id } from "./_batch-1216.mjs";

const profileId = id(1, "e");
const profile = {
  id: profileId,
  title: "Senior Go Engineer",
  status: "confirmed",
  seniorityLevel: "senior",
  rawText: "Build reliable distributed Go services.",
  hasOriginalDocument: false,
  refinementNote: "",
  requirements: [
    { name: "Go", target: "Proficient", kind: "skill", category: "programming_language", type: "required", evidenceText: null },
    { name: "PostgreSQL", target: "Proficient", kind: "skill", category: "database", type: "required", evidenceText: null },
  ],
  createdAt: "2026-12-10T08:00:00Z",
};

export default {
  name: "remove-candidate-goals",
  path: `/role-profiles/${profileId}`,
  viewport: { width: 1280, height: 1100 },
  user: candidate,
  api(u) {
    if (u.pathname === `/role-profiles/${profileId}`) return profile;
    if (u.pathname === `/role-profiles/${profileId}/insights`) {
      return {
        role_profile_id: profileId,
        tier: 0,
        goal: {
          role_profile_id: profileId,
          target_date: "2027-01-15",
          weekly_sessions_target: 3,
          target_score: 80,
          priority_item_ids: [],
        },
        pacing: {
          status: "on_track",
          days_remaining: 19,
          sessions_last_7d: 2,
          weekly_sessions_target: 3,
          required_sessions_per_week: 3,
          current_readiness_score: 76,
          target_score: 80,
          score_gap: 4,
          completed_sessions_count: 5,
        },
        recommendations: [
          {
            code: "set_practice_goal",
            severity: "info",
            title: "Keep up your weekly pace",
            description: "You are 4 points away from your target score of 80.",
            action_type: "start_practice",
            focus_item_id: null,
          },
        ],
        topic_gaps: [],
        score_trend: [],
        skill_radar: [],
        time_vs_score: [],
        depth_and_traps: {
          follow_up_recovery: { total_follow_ups: 0, recovered_count: 0, recovery_rate: 0 },
          zero_point_traps: [],
        },
      };
    }
  },
  selector: "main",
};
