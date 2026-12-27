// Role profile detail: remove CandidateGoalInsightsPanel (Goals section for candidate).
import { candidate, id } from "./_batch-1216.mjs";

const profileId = id(1, "e");
const profile = {
  id: profileId,
  title: "Senior Go Engineer",
  status: "confirmed",
  seniority_level: "senior",
  raw_text: "Build reliable distributed Go services.",
  has_document: false,
  requirements: [
    { id: id(1, "a"), name: "Go", target: "programming_language", type: "required" },
    { id: id(2, "a"), name: "PostgreSQL", target: "technology", type: "required" },
  ],
  created_at: "2026-12-10T08:00:00Z",
  updated_at: "2026-12-15T08:00:00Z",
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
          weekly_target: 3,
          current_avg_score: 76,
          target_score: 80,
        },
        score_trend: [],
        skill_radar: [],
        time_vs_score: [],
        suggestions: [],
        depth_and_traps: {
          follow_up_recovery: { total_follow_ups: 0, recovered_count: 0, recovery_rate: 0 },
          zero_point_traps: [],
        },
      };
    }
  },
  selector: "main",
};
