import { apiClient } from "@/lib/api/client";

export interface CandidateGoal {
  role_profile_id: string;
  weekly_sessions_target: number;
  target_score: number;
  target_date?: string | null;
  priority_item_ids: string[];
  created_at: string;
  updated_at: string;
}

export interface UpsertCandidateGoalInput {
  weekly_sessions_target: number;
  target_score: number;
  target_date?: string | null;
  priority_item_ids: string[];
}

export interface DifficultyStat {
  difficulty: string;
  question_count: number;
  avg_score: number | null;
  skip_rate: number;
}

export interface QuestionTypeStat {
  question_type: string;
  question_count: number;
  avg_score: number | null;
  skip_rate: number;
}

export interface MetricTrendPoint {
  interview_id: string;
  completed_at: string;
  metric_id: string;
  metric_name: string;
  score: number;
}

export interface RoadmapTopicGap {
  item_id: string;
  title: string;
  priority: boolean;
  status: string;
  avg_score: number | null;
  question_count: number;
}

export interface ReflexSummary {
  voice_turn_count: number;
  median_thinking_ms: number | null;
  median_speaking_ms: number | null;
  avg_retake_count: number;
  total_nudges: number;
  total_repeats: number;
  low_confidence_rate: number;
  stopped_early_sessions: number;
  weak_signal_questions: number;
  off_focus_questions: number;
}

export interface GoalPacing {
  status: "on_track" | "at_risk" | "behind" | "achieved" | "no_goal";
  sessions_this_week: number;
  weekly_target: number;
  achieved_topics: number;
  total_topics: number;
  latest_avg_score: number | null;
  target_score: number;
  days_remaining?: number | null;
  readiness_percent: number;
}

export interface TurnScatterPoint {
  difficulty: string;
  question_type: string;
  score: number;
  client_thinking_ms: number;
}

export interface CandidateRecommendation {
  code: string;
  severity: "info" | "warning" | "action";
  title: string;
  detail: string;
  params?: Record<string, unknown>;
  action_type:
    "start_practice" | "focus_topic" | "review_strategy" | "set_goal";
  focus_item_id?: string | null;
}

export interface FollowUpRecovery {
  follow_up_question_count: number;
  recovered_count: number;
  recovery_rate: number;
  diagnosis: "structuring_gap" | "depth_gap" | "balanced" | "insufficient_data";
}

export interface ZeroPointTrap {
  criterion_name: string;
  metric_name: string;
  attempts: number;
  zero_count: number;
  zero_rate: number;
  avg_ratio: number;
}

export interface CandidateRoleInsights {
  role_profile_id: string;
  role_profile_title: string;
  tier: number;
  completed_sessions: number;
  voice_turn_count: number;
  goal: CandidateGoal | null;
  pacing: GoalPacing;
  topic_gaps: RoadmapTopicGap[];
  difficulty_breakdown: DifficultyStat[];
  question_types: QuestionTypeStat[];
  metric_trend: MetricTrendPoint[];
  turn_scatter: TurnScatterPoint[];
  reflex?: ReflexSummary | null;
  follow_up_recovery?: FollowUpRecovery | null;
  zero_point_traps?: ZeroPointTrap[];
  recommendations: CandidateRecommendation[];
}

export interface MetricDelta {
  metric_name: string;
  current_score: number;
  baseline_score: number | null;
  delta: number | null;
}

export interface InterviewDelta {
  interview_id: string;
  role_profile_id: string;
  baseline_session_count: number;
  current_score: number | null;
  baseline_avg_score: number | null;
  score_delta: number | null;
  current_thinking_ms: number | null;
  baseline_thinking_ms: number | null;
  thinking_delta_ms: number | null;
  current_avg_retakes: number;
  baseline_avg_retakes: number | null;
  sessions_this_week: number;
  weekly_target?: number | null;
  metric_deltas: MetricDelta[];
}

export interface RecruiterGoal {
  job_posting_id: string;
  target_hires: number;
  target_deadline: string;
  min_score_threshold: number;
  target_applications?: number | null;
  target_interviewed?: number | null;
  target_qualified?: number | null;
  effective_applications: number;
  effective_interviewed: number;
  effective_qualified: number;
  created_at: string;
  updated_at: string;
}

export interface UpsertRecruiterGoalInput {
  target_hires: number;
  target_deadline: string;
  min_score_threshold: number;
  target_applications?: number | null;
  target_interviewed?: number | null;
  target_qualified?: number | null;
}

export interface FunnelCounts {
  applied: number;
  cv_approved: number;
  interviewed: number;
  erased_interviews: number;
  qualified: number;
  hired: number;
  pending_cv_over_48h: number;
  timed_out_count: number;
  stopped_early_count: number;
  completed_count: number;
  avg_score: number | null;
  cv_pass_rate: number;
  qualification_rate: number;
}

export interface RecruiterPacing {
  status:
    "on_track" | "at_risk" | "behind" | "achieved" | "too_early" | "no_goal";
  days_open: number;
  days_remaining?: number | null;
  hires_progress_pct: number;
  time_elapsed_pct: number;
}

export interface SlotForecast {
  slots_purchased?: boolean;
  total_slots: number;
  consumed_slots: number;
  remaining_slots: number;
  estimated_slots_needed: number;
  shortfall_slots: number;
  used_qualification_rate: number;
  using_default_rate: boolean;
}

export interface AnonymizedQuestionHealth {
  core_question_id: string;
  content: string;
  difficulty: string;
  sample_count: number;
  avg_score: number | null;
  skip_rate: number;
  avg_repeats: number;
}

export interface RecruiterSuggestion {
  code: string;
  severity: "info" | "warning" | "critical";
  title: string;
  detail: string;
  action_type:
    | "review_cvs"
    | "adjust_duration"
    | "review_question_bank"
    | "fund_slots"
    | "review_qualified"
    | "improve_jd"
    | "set_goal";
}

export interface JobPostingIntelligence {
  job_posting_id: string;
  title: string;
  status: string;
  goal: RecruiterGoal | null;
  funnel: FunnelCounts;
  pacing: RecruiterPacing;
  slot_forecast: SlotForecast;
  score_distribution: number[];
  question_health: AnonymizedQuestionHealth[];
  suggestions: RecruiterSuggestion[];
}

export interface QuotaItem {
  key: string;
  label: string;
  used: number;
  limit: number;
}

export interface CandidateUsage {
  practice_sessions_total: number;
  practice_sessions_completed: number;
  questions_answered: number;
  total_speaking_ms: number;
  active_days_in_window: number;
  coins_spent_in_window: number;
  role_profiles_count: number;
  applications_count: number;
}

export interface RecruiterUsage {
  active_postings_count: number;
  total_postings_count: number;
  reusable_questions_count: number;
  applications_in_window: number;
  interviews_consumed_in_window: number;
  qualified_in_window: number;
  coins_spent_in_window: number;
  coins_per_qualified: number | null;
}

export interface AccountUsage {
  window_days: number;
  from?: string;
  to?: string;
  role: string;
  quotas: QuotaItem[];
  candidate?: CandidateUsage | null;
  recruiter?: RecruiterUsage | null;
}

export interface AICostByTask {
  task: string;
  calls: number;
  succeeded: number;
  failed: number;
  cost_usd: string;
  unpriced_calls?: number;
}

export interface AdminAccountUsage {
  user_id: string;
  role: string;
  plan_tier: string;
  window_days: number;
  billed_calls_in_window: number;
  actor_calls_in_window: number;
  billed_cost_usd_in_window: string;
  all_time_billed_cost_usd: string;
  unpriced_calls_in_window?: number;
  unpriced_calls_all_time?: number;
  coins_deposited_in_window: number;
  coins_spent_in_window: number;
  by_task: AICostByTask[];
  quotas: QuotaItem[];
  candidate?: CandidateUsage | null;
  recruiter?: RecruiterUsage | null;
}

interface ApiEnvelope<T> {
  data: T;
}

export async function getCandidateRoleInsights(
  roleProfileId: string,
): Promise<CandidateRoleInsights> {
  const res = await apiClient.get<ApiEnvelope<CandidateRoleInsights>>(
    `/role-profiles/${roleProfileId}/insights`,
  );
  return res.data.data;
}

export async function upsertCandidateGoal(
  roleProfileId: string,
  input: UpsertCandidateGoalInput,
): Promise<CandidateGoal> {
  const res = await apiClient.put<ApiEnvelope<CandidateGoal>>(
    `/role-profiles/${roleProfileId}/goal`,
    input,
  );
  return res.data.data;
}

export async function deleteCandidateGoal(
  roleProfileId: string,
): Promise<void> {
  await apiClient.delete(`/role-profiles/${roleProfileId}/goal`);
}

export async function getJobPostingIntelligence(
  jobPostingId: string,
): Promise<JobPostingIntelligence> {
  const res = await apiClient.get<ApiEnvelope<JobPostingIntelligence>>(
    `/job-postings/${jobPostingId}/intelligence`,
  );
  return res.data.data;
}

export async function upsertRecruiterGoal(
  jobPostingId: string,
  input: UpsertRecruiterGoalInput,
): Promise<RecruiterGoal> {
  const res = await apiClient.put<ApiEnvelope<RecruiterGoal>>(
    `/job-postings/${jobPostingId}/goal`,
    input,
  );
  return res.data.data;
}

export async function deleteRecruiterGoal(jobPostingId: string): Promise<void> {
  await apiClient.delete(`/job-postings/${jobPostingId}/goal`);
}

export type AccountUsageQuery =
  | number
  | { windowDays?: number; from?: string; to?: string };

export async function getAccountUsage(
  query: AccountUsageQuery = 30,
): Promise<AccountUsage> {
  const params =
    typeof query === "number"
      ? { window: `${query}d` }
      : query.from && query.to
        ? { from: query.from, to: query.to }
        : { window: `${query.windowDays ?? 30}d` };
  const res = await apiClient.get<ApiEnvelope<AccountUsage>>("/account/usage", {
    params,
  });
  return res.data.data;
}

export async function getAdminAccountUsage(
  userId: string,
  windowDays = 30,
): Promise<AdminAccountUsage> {
  const res = await apiClient.get<ApiEnvelope<AdminAccountUsage>>(
    `/admin/users/${userId}/usage`,
    { params: { window: `${windowDays}d` } },
  );
  return res.data.data;
}

export async function getInterviewDelta(
  interviewId: string,
): Promise<InterviewDelta> {
  const res = await apiClient.get<ApiEnvelope<InterviewDelta>>(
    `/interviews/${interviewId}/delta`,
  );
  return res.data.data;
}

export interface ReusableQuestionCalibration {
  reusable_question_id: string;
  difficulty: string;
  sample_count: number;
  status: "insufficient_data" | "ready";
  avg_score: number | null;
  score_stddev: number | null;
  skip_rate: number | null;
  repeat_rate: number | null;
  avg_follow_ups: number | null;
  p50_thinking_ms: number | null;
  calibration_tags: string[];
}

export interface ReusableBankAnalytics {
  summary: {
    total_active: number;
    with_data_count: number;
    needs_attention_count: number;
  };
  items: ReusableQuestionCalibration[];
}

export interface InterviewTypeEconomics {
  sessions: number;
  total_ai_cost_usd: string;
  avg_ai_cost_usd: string;
  unpriced_calls?: number;
}

export interface PlanTierEconomics {
  plan_tier: string;
  role: string;
  active_accounts: number;
  coins_spent: number;
  total_ai_cost_usd: string;
  unpriced_calls?: number;
  usd_per_100_coins: string | null;
}

export interface InefficientAccount {
  user_id: string;
  name: string;
  email: string;
  role: string;
  plan_tier: string;
  total_ai_cost_usd: string;
  coins_spent: number;
  usd_per_100_coins: string | null;
}

export interface AdminUnitEconomics {
  window_days: number;
  by_interview_type: Record<string, InterviewTypeEconomics>;
  non_interview_ai_cost_usd: string;
  non_interview_unpriced_calls?: number;
  by_plan_tier: PlanTierEconomics[];
  top_inefficient_accounts: InefficientAccount[];
}

export interface OperationalAnomaly {
  code: string;
  severity: "warning" | "critical";
  detected_at: string;
  params: Record<string, unknown>;
  link_path: string;
}

export interface AdminAnomalyFeed {
  generated_at: string;
  anomalies: OperationalAnomaly[];
}

export interface VoiceCatalogHealth {
  voice_id: string;
  voice_name: string;
  turn_count: number;
  repeat_rate: number;
  low_confidence_rate: number;
  avg_retake_count: number;
  reconnect_rate: number;
}

export interface AdminVoiceHealth {
  window_days: number;
  overall: {
    total_turns: number;
    voice_turns: number;
    stt_failure_rate: number;
    low_confidence_rate: number;
    avg_retake_count: number;
    text_fallback_rate: number;
    reconnect_rate: number;
    nudge_rate: number;
  };
  by_voice: VoiceCatalogHealth[];
}

export async function getReusableBankAnalytics(): Promise<ReusableBankAnalytics> {
  const res = await apiClient.get<ApiEnvelope<ReusableBankAnalytics>>(
    "/recruiter/question-bank/analytics",
  );
  return res.data.data;
}

export async function getAdminUnitEconomics(
  windowDays = 30,
): Promise<AdminUnitEconomics> {
  const res = await apiClient.get<ApiEnvelope<AdminUnitEconomics>>(
    "/admin/analytics/unit-economics",
    { params: { window: `${windowDays}d` } },
  );
  return res.data.data;
}

export async function getAdminAnomalies(): Promise<AdminAnomalyFeed> {
  const res = await apiClient.get<ApiEnvelope<AdminAnomalyFeed>>(
    "/admin/analytics/anomalies",
  );
  return res.data.data;
}

export async function getAdminVoiceHealth(
  windowDays = 30,
): Promise<AdminVoiceHealth> {
  const res = await apiClient.get<ApiEnvelope<AdminVoiceHealth>>(
    "/admin/analytics/voice-health",
    { params: { window: `${windowDays}d` } },
  );
  return res.data.data;
}

export interface PreFlightCheck {
  code: string;
  status: "pass" | "warn" | "fail";
  title: string;
  detail: string;
}

export interface PreFlightReadiness {
  job_posting_id: string;
  readiness_score: number;
  ready_to_submit: boolean;
  submission_count: number;
  last_reject_reason?: string | null;
  seniority_level: string;
  required_skill_count: number;
  recommended_max_required: number;
  checks: PreFlightCheck[];
}

export interface VideoTimelineEvent {
  type: string;
  start_ms: number | null;
  end_ms: number | null;
  evidence: string;
}

export interface VideoTimelineChapter {
  question_number: number;
  core_question_id: string;
  question_text: string;
  difficulty: string;
  score: number | null;
  start_ms: number;
  end_ms?: number | null;
  events: VideoTimelineEvent[];
}

export interface VideoQuestionTimeline {
  application_id: string;
  interview_id: string;
  clock_exact: boolean;
  analysis_status: string;
  summary?: string | null;
  chapters: VideoTimelineChapter[];
  unaligned_events: VideoTimelineEvent[];
}

export async function getJobPostingPreFlight(
  jobPostingId: string,
): Promise<PreFlightReadiness> {
  const res = await apiClient.get<ApiEnvelope<PreFlightReadiness>>(
    `/job-postings/${jobPostingId}/preflight`,
  );
  return res.data.data;
}

export async function getApplicationVideoTimeline(
  jobPostingId: string,
  applicationId: string,
): Promise<VideoQuestionTimeline> {
  const res = await apiClient.get<ApiEnvelope<VideoQuestionTimeline>>(
    `/job-postings/${jobPostingId}/applications/${applicationId}/video-timeline`,
  );
  return res.data.data;
}
