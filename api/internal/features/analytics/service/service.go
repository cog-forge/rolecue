package service

import (
	"context"
	"fmt"
	"math"
	"sort"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/analytics/domain"
	"github.com/cog-forge/rolecue/api/internal/features/analytics/repository"
	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// Store is the persistence contract required by Service.
type Store interface {
	RoleProfileMeta(ctx context.Context, roleProfileID, candidateID uuid.UUID) (repository.RoleProfileMeta, error)
	ListCandidateRoleProfiles(ctx context.Context, candidateID uuid.UUID) ([]repository.RoleProfileMeta, error)
	GetCandidateGoal(ctx context.Context, roleProfileID, candidateID uuid.UUID) (*domain.CandidateGoal, error)
	UpsertCandidateGoal(ctx context.Context, roleProfileID, candidateID uuid.UUID, in domain.UpsertCandidateGoalInput) (domain.CandidateGoal, error)
	DeleteCandidateGoal(ctx context.Context, roleProfileID, candidateID uuid.UUID) error
	ValidatePriorityItemIDs(ctx context.Context, roleProfileID uuid.UUID, ids []uuid.UUID) error
	CandidatePracticeSnapshot(ctx context.Context, roleProfileID uuid.UUID, priorityIDs []uuid.UUID, targetScore float64) (repository.CandidatePracticeSnapshot, error)
	InterviewDelta(ctx context.Context, interviewID, candidateID uuid.UUID) (domain.InterviewDelta, error)

	JobPostingMeta(ctx context.Context, postingID, recruiterID uuid.UUID) (repository.JobPostingMeta, error)
	GetRecruiterGoal(ctx context.Context, postingID, recruiterID uuid.UUID) (*domain.RecruiterGoal, error)
	UpsertRecruiterGoal(ctx context.Context, postingID, recruiterID uuid.UUID, in domain.UpsertRecruiterGoalInput) (domain.RecruiterGoal, error)
	DeleteRecruiterGoal(ctx context.Context, postingID, recruiterID uuid.UUID) error
	JobPostingFunnel(ctx context.Context, postingID uuid.UUID, erasedInterviews int32, minScore float64) (domain.FunnelCounts, error)
	AnonymizedQuestionHealth(ctx context.Context, postingID uuid.UUID) ([]domain.AnonymizedQuestionHealth, error)
	JobPostingScores(ctx context.Context, postingID uuid.UUID) ([]float64, error)

	AccountMeta(ctx context.Context, userID uuid.UUID) (repository.AccountMeta, error)
	QuotaState(ctx context.Context, userID uuid.UUID) (repository.QuotaState, error)
	CandidateUsageStats(ctx context.Context, userID uuid.UUID, window domain.UsageWindow) (domain.CandidateUsage, error)
	RecruiterUsageStats(ctx context.Context, userID uuid.UUID, window domain.UsageWindow) (domain.RecruiterUsage, error)
	AdminAICostStats(ctx context.Context, userID uuid.UUID, windowDays int) (repository.AdminAICostSnapshot, error)

	ReusableBankCalibrationRaw(ctx context.Context, recruiterID uuid.UUID) ([]repository.ReusableQuestionRaw, error)
	AdminUnitEconomicsData(ctx context.Context, windowDays int) (domain.AdminUnitEconomics, error)
	AdminAnomaliesData(ctx context.Context, now time.Time) ([]domain.OperationalAnomaly, error)
	AdminVoiceHealthData(ctx context.Context, windowDays int) (domain.AdminVoiceHealth, error)

	CandidateDepthAndTraps(ctx context.Context, roleProfileID uuid.UUID) (repository.FollowUpRecoveryRaw, []domain.ZeroPointTrap, error)
	JobPostingPreFlightRaw(ctx context.Context, postingID, recruiterID uuid.UUID) (repository.PreFlightRaw, error)
	ApplicationVideoTimelineData(ctx context.Context, postingID, applicationID, recruiterID uuid.UUID) (repository.VideoTimelineRaw, error)
	RecordVideoAnalysisAccess(ctx context.Context, recruiterID, applicationID, interviewID uuid.UUID) error
}

// EntitlementReader resolves effective per-account entitlements (overrides, account config,
// system defaults, and active purchased capacity).
type EntitlementReader interface {
	Int(ctx context.Context, userID uuid.UUID, key string) (int64, string, error)
}

type Service struct {
	store        Store
	entitlements EntitlementReader
	now          func() time.Time
}

func NewService(store Store) *Service {
	return &Service{store: store, now: func() time.Time { return time.Now().UTC() }}
}

func (s *Service) SetEntitlementReader(r EntitlementReader) {
	s.entitlements = r
}

func (s *Service) resolveQuotaState(ctx context.Context, userID uuid.UUID) (repository.QuotaState, error) {
	quotas, err := s.store.QuotaState(ctx, userID)
	if err != nil {
		return quotas, err
	}
	if s.entitlements != nil {
		if limit, _, err := s.entitlements.Int(ctx, userID, qbank2.KeyMaxActive); err == nil && limit > 0 {
			quotas.ReusableQuestionsLimit = limit
		}
	}
	return quotas, nil
}

// --- Candidate Goals & Insights ---

func (s *Service) GetCandidateGoal(ctx context.Context, roleProfileID, candidateID uuid.UUID) (*domain.CandidateGoal, error) {
	if _, err := s.store.RoleProfileMeta(ctx, roleProfileID, candidateID); err != nil {
		return nil, err
	}
	return s.store.GetCandidateGoal(ctx, roleProfileID, candidateID)
}

func (s *Service) UpsertCandidateGoal(ctx context.Context, roleProfileID, candidateID uuid.UUID, in domain.UpsertCandidateGoalInput) (domain.CandidateGoal, error) {
	if _, err := s.store.RoleProfileMeta(ctx, roleProfileID, candidateID); err != nil {
		return domain.CandidateGoal{}, err
	}
	if in.WeeklySessionsTarget == 0 {
		in.WeeklySessionsTarget = 3
	}
	if in.WeeklySessionsTarget < 1 || in.WeeklySessionsTarget > 21 {
		return domain.CandidateGoal{}, apperror.New(apperror.CodeValidation, "weekly_sessions_target must be between 1 and 21")
	}
	if in.TargetScore == 0 {
		in.TargetScore = domain.DefaultCandidateTargetScore
	}
	if in.TargetScore < 1 || in.TargetScore > 100 {
		return domain.CandidateGoal{}, apperror.New(apperror.CodeValidation, "target_score must be between 1 and 100")
	}
	if len(in.PriorityItemIDs) > 0 {
		seen := make(map[uuid.UUID]struct{}, len(in.PriorityItemIDs))
		deduped := make([]uuid.UUID, 0, len(in.PriorityItemIDs))
		for _, id := range in.PriorityItemIDs {
			if _, ok := seen[id]; !ok {
				seen[id] = struct{}{}
				deduped = append(deduped, id)
			}
		}
		in.PriorityItemIDs = deduped
	}
	if len(in.PriorityItemIDs) > domain.MaxPriorityRoadmapItems {
		return domain.CandidateGoal{}, apperror.New(apperror.CodeValidation, fmt.Sprintf("at most %d priority topics are allowed", domain.MaxPriorityRoadmapItems))
	}
	if err := s.store.ValidatePriorityItemIDs(ctx, roleProfileID, in.PriorityItemIDs); err != nil {
		return domain.CandidateGoal{}, err
	}
	return s.store.UpsertCandidateGoal(ctx, roleProfileID, candidateID, in)
}

func (s *Service) InterviewDelta(ctx context.Context, interviewID, candidateID uuid.UUID) (domain.InterviewDelta, error) {
	return s.store.InterviewDelta(ctx, interviewID, candidateID)
}

func (s *Service) DeleteCandidateGoal(ctx context.Context, roleProfileID, candidateID uuid.UUID) error {
	if _, err := s.store.RoleProfileMeta(ctx, roleProfileID, candidateID); err != nil {
		return err
	}
	return s.store.DeleteCandidateGoal(ctx, roleProfileID, candidateID)
}

func (s *Service) CandidateRoleInsights(ctx context.Context, roleProfileID, candidateID uuid.UUID) (domain.CandidateRoleInsights, error) {
	meta, err := s.store.RoleProfileMeta(ctx, roleProfileID, candidateID)
	if err != nil {
		return domain.CandidateRoleInsights{}, err
	}
	return s.buildCandidateInsights(ctx, meta)
}

func (s *Service) CandidateOverviewInsights(ctx context.Context, candidateID uuid.UUID) (domain.CandidateOverviewInsights, error) {
	profiles, err := s.store.ListCandidateRoleProfiles(ctx, candidateID)
	if err != nil {
		return domain.CandidateOverviewInsights{}, err
	}
	out := domain.CandidateOverviewInsights{Profiles: make([]domain.CandidateOverviewProfile, 0, len(profiles))}
	for _, meta := range profiles {
		ins, err := s.buildCandidateInsights(ctx, meta)
		if err != nil {
			return domain.CandidateOverviewInsights{}, err
		}
		item := domain.CandidateOverviewProfile{
			RoleProfileID:     meta.ID,
			Title:             meta.Title,
			Tier:              ins.Tier,
			CompletedSessions: ins.CompletedSessions,
			Goal:              ins.Goal,
			Pacing:            ins.Pacing,
		}
		if len(ins.Recommendations) > 0 {
			top := ins.Recommendations[0]
			item.TopRecommendation = &top
		}
		out.Profiles = append(out.Profiles, item)
	}
	return out, nil
}

func (s *Service) buildCandidateInsights(ctx context.Context, meta repository.RoleProfileMeta) (domain.CandidateRoleInsights, error) {
	goal, err := s.store.GetCandidateGoal(ctx, meta.ID, meta.CandidateID)
	if err != nil {
		return domain.CandidateRoleInsights{}, err
	}
	var priorityIDs []uuid.UUID
	targetScore := domain.DefaultCandidateTargetScore
	if goal != nil {
		priorityIDs = goal.PriorityItemIDs
		targetScore = goal.TargetScore
	}
	snap, err := s.store.CandidatePracticeSnapshot(ctx, meta.ID, priorityIDs, targetScore)
	if err != nil {
		return domain.CandidateRoleInsights{}, err
	}
	fuRaw, traps, err := s.store.CandidateDepthAndTraps(ctx, meta.ID)
	if err != nil {
		return domain.CandidateRoleInsights{}, err
	}

	tier := computeCandidateTier(snap.CompletedSessions, snap.Reflex.VoiceTurnCount)
	pacing := computeCandidatePacing(goal, snap, s.now())
	recs := buildCandidateRecommendations(tier, goal, pacing, snap)

	out := domain.CandidateRoleInsights{
		RoleProfileID:       meta.ID,
		RoleProfileTitle:    meta.Title,
		Tier:                tier,
		CompletedSessions:   snap.CompletedSessions,
		VoiceTurnCount:      snap.Reflex.VoiceTurnCount,
		Goal:                goal,
		Pacing:              pacing,
		TopicGaps:           nonNilSlice(snap.TopicGaps),
		DifficultyBreakdown: nonNilSlice(snap.DifficultyStats),
		QuestionTypes:       nonNilSlice(snap.QuestionTypeStats),
		MetricTrend:         []domain.MetricTrendPoint{},
		TurnScatter:         []domain.TurnScatterPoint{},
		FollowUpRecovery:    computeFollowUpRecovery(fuRaw),
		ZeroPointTraps:      nonNilSlice(traps),
		Recommendations:     nonNilSlice(recs),
	}
	// Cold-start guardrail: only expose longitudinal trend, scatter & reflex summary at Tier 2.
	if tier >= 2 {
		out.MetricTrend = nonNilSlice(snap.MetricTrend)
		out.TurnScatter = nonNilSlice(snap.TurnScatter)
		reflex := snap.Reflex
		out.Reflex = &reflex
	}
	return out, nil
}

func computeCandidateTier(completedSessions, voiceTurns int32) int {
	if completedSessions <= 0 {
		return 0
	}
	if completedSessions >= domain.CandidateTier2MinSessions && voiceTurns >= domain.CandidateTier2MinVoiceTurns {
		return 2
	}
	return 1
}

func computeCandidatePacing(goal *domain.CandidateGoal, snap repository.CandidatePracticeSnapshot, now time.Time) domain.GoalPacing {
	targetScore := domain.DefaultCandidateTargetScore
	weeklyTarget := int32(3)
	if goal != nil {
		targetScore = goal.TargetScore
		weeklyTarget = goal.WeeklySessionsTarget
	}

	var achieved int32
	for _, t := range snap.TopicGaps {
		if t.Status == "achieved" {
			achieved++
		}
	}
	totalTopics := int32(len(snap.TopicGaps))

	// Readiness combines topic coverage (60%) and latest average score vs target (40%).
	var readiness float64
	if totalTopics > 0 {
		readiness += 60.0 * (float64(achieved) / float64(totalTopics))
	}
	if snap.LatestAvgScore != nil && targetScore > 0 {
		scoreRatio := math.Min(*snap.LatestAvgScore/targetScore, 1.0)
		if totalTopics > 0 {
			readiness += 40.0 * scoreRatio
		} else {
			readiness = 100.0 * scoreRatio
		}
	}

	p := domain.GoalPacing{
		Status:           "no_goal",
		SessionsThisWeek: snap.SessionsThisWeek,
		WeeklyTarget:     weeklyTarget,
		AchievedTopics:   achieved,
		TotalTopics:      totalTopics,
		LatestAvgScore:   snap.LatestAvgScore,
		TargetScore:      targetScore,
		ReadinessPercent: int32(math.Round(readiness)),
	}
	if goal == nil {
		return p
	}
	if goal.TargetDate != nil && *goal.TargetDate != "" {
		if parsed, err := time.Parse("2006-01-02", *goal.TargetDate); err == nil {
			days := int32(math.Ceil(parsed.Sub(now.Truncate(24*time.Hour)).Hours() / 24.0))
			p.DaysRemaining = &days
		}
	}

	if snap.LatestAvgScore != nil && *snap.LatestAvgScore >= targetScore && (totalTopics == 0 || achieved == totalTopics) {
		p.Status = "achieved"
		return p
	}
	if snap.CompletedSessions == 0 {
		p.Status = "on_track"
		return p
	}
	switch {
	case snap.SessionsThisWeek >= weeklyTarget:
		p.Status = "on_track"
	case p.DaysRemaining != nil && *p.DaysRemaining <= 14 && p.ReadinessPercent < 65:
		p.Status = "behind"
	case snap.SessionsThisWeek == 0:
		p.Status = "behind"
	default:
		p.Status = "at_risk"
	}
	return p
}

func buildCandidateRecommendations(tier int, goal *domain.CandidateGoal, pacing domain.GoalPacing, snap repository.CandidatePracticeSnapshot) []domain.CandidateRecommendation {
	var recs []domain.CandidateRecommendation

	if tier == 0 {
		recs = append(recs, domain.CandidateRecommendation{
			Code:       "diagnostic_baseline",
			Severity:   "action",
			Title:      "Start your first baseline practice",
			Detail:     "Complete one practice session to measure your baseline across topics and question difficulties.",
			ActionType: "start_practice",
		})
		if goal == nil {
			recs = append(recs, domain.CandidateRecommendation{
				Code:       "set_practice_goal",
				Severity:   "info",
				Title:      "Set a practice goal",
				Detail:     "Choose your weekly practice cadence, target score, and up to 3 priority roadmap topics.",
				ActionType: "set_goal",
			})
		}
		return recs
	}

	// 1. Priority topic or weakest unachieved topic -> 1-click focused practice.
	if focus := pickFocusTopic(snap.TopicGaps, pacing.TargetScore); focus != nil {
		id := focus.ItemID
		detail := fmt.Sprintf("Topic \"%s\" has not been practiced yet. Start a focused session to build mastery.", focus.Title)
		if focus.AvgScore != nil {
			detail = fmt.Sprintf("Topic \"%s\" currently averages %.0f/100 (target %.0f). Practice focused questions on this topic next.", focus.Title, *focus.AvgScore, pacing.TargetScore)
		}
		recs = append(recs, domain.CandidateRecommendation{
			Code:        "focus_weak_topic",
			Severity:    "action",
			Title:       fmt.Sprintf("Focus next on %s", focus.Title),
			Detail:      detail,
			ActionType:  "focus_topic",
			FocusItemID: &id,
		})
	}

	// 2. Steering signal & early-stop coaching ([S8]).
	if snap.Reflex.OffFocusQuestions >= 2 {
		recs = append(recs, domain.CandidateRecommendation{
			Code:       "off_focus_answers",
			Severity:   "warning",
			Title:      "Keep answers directly on the question",
			Detail:     fmt.Sprintf("%d questions were marked off-focus. Spend 10 seconds identifying the core ask before expanding.", snap.Reflex.OffFocusQuestions),
			ActionType: "review_strategy",
		})
	} else if snap.Reflex.StoppedEarlySessions > 0 || snap.Reflex.WeakSignalQuestions >= 3 {
		recs = append(recs, domain.CandidateRecommendation{
			Code:       "weak_signal_pattern",
			Severity:   "warning",
			Title:      "Strengthen core fundamentals before raising difficulty",
			Detail:     fmt.Sprintf("%d questions received weak signals (%d early-stopped sessions). Review fundamentals on your weakest topic first.", snap.Reflex.WeakSignalQuestions, snap.Reflex.StoppedEarlySessions),
			ActionType: "start_practice",
		})
	}

	// 3. Difficulty cliff coaching.
	for _, d := range snap.DifficultyStats {
		if d.Difficulty == "hard" && d.QuestionCount >= 3 && d.AvgScore != nil && *d.AvgScore < 60 {
			recs = append(recs, domain.CandidateRecommendation{
				Code:       "hard_difficulty_gap",
				Severity:   "info",
				Title:      "Build confidence on hard questions",
				Detail:     fmt.Sprintf("Hard questions average %.0f/100 across %d attempts (%.0f%% skipped). Practice trade-offs and edge cases.", *d.AvgScore, d.QuestionCount, d.SkipRate*100),
				ActionType: "start_practice",
			})
		}
	}

	// 4. Tier 2 Reflex coaching (only when >= 3 sessions & >= 15 voice turns).
	if tier >= 2 {
		if snap.Reflex.MedianThinkingMs != nil && *snap.Reflex.MedianThinkingMs > 25000 && snap.LatestAvgScore != nil && *snap.LatestAvgScore >= 75 {
			recs = append(recs, domain.CandidateRecommendation{
				Code:       "slow_reflex_high_knowledge",
				Severity:   "info",
				Title:      "Speed up spoken response reflex",
				Detail:     fmt.Sprintf("Your answers are strong (%.0f/100) but median thinking time is %.0fs with %.1f retakes/question. Try answering in one take.", *snap.LatestAvgScore, float64(*snap.Reflex.MedianThinkingMs)/1000.0, snap.Reflex.AvgRetakeCount),
				ActionType: "review_strategy",
			})
		} else if snap.Reflex.MedianThinkingMs != nil && *snap.Reflex.MedianThinkingMs < 5000 && snap.LatestAvgScore != nil && *snap.LatestAvgScore < 55 {
			recs = append(recs, domain.CandidateRecommendation{
				Code:       "rushed_answers",
				Severity:   "warning",
				Title:      "Pause briefly to structure before speaking",
				Detail:     fmt.Sprintf("Median thinking time is under 5s while scores average %.0f/100. Take 10–15 seconds to outline your answer (STAR / Problem-Solution).", *snap.LatestAvgScore),
				ActionType: "review_strategy",
			})
		}
	}

	// 5. Pacing alert when goal is set.
	if goal != nil && pacing.Status == "behind" {
		recs = append(recs, domain.CandidateRecommendation{
			Code:       "pacing_behind",
			Severity:   "warning",
			Title:      "Behind weekly practice goal",
			Detail:     fmt.Sprintf("You completed %d/%d sessions this week. Schedule your next practice session to stay on track.", pacing.SessionsThisWeek, pacing.WeeklyTarget),
			ActionType: "start_practice",
		})
	}

	if goal == nil {
		recs = append(recs, domain.CandidateRecommendation{
			Code:       "set_practice_goal",
			Severity:   "info",
			Title:      "Set a target score and timeline",
			Detail:     "Add a practice goal to track weekly pacing and readiness percentage.",
			ActionType: "set_goal",
		})
	}
	return recs
}

func pickFocusTopic(topics []domain.RoadmapTopicGap, targetScore float64) *domain.RoadmapTopicGap {
	if len(topics) == 0 {
		return nil
	}
	candidates := make([]domain.RoadmapTopicGap, 0, len(topics))
	for _, t := range topics {
		if t.Status != "achieved" {
			candidates = append(candidates, t)
		}
	}
	if len(candidates) == 0 {
		return nil
	}
	sort.SliceStable(candidates, func(i, j int) bool {
		if candidates[i].Priority != candidates[j].Priority {
			return candidates[i].Priority
		}
		si := -1.0
		if candidates[i].AvgScore != nil {
			si = *candidates[i].AvgScore
		}
		sj := -1.0
		if candidates[j].AvgScore != nil {
			sj = *candidates[j].AvgScore
		}
		return si < sj
	})
	best := candidates[0]
	return &best
}

// --- Recruiter Goals & Hiring Intelligence ---

func (s *Service) GetRecruiterGoal(ctx context.Context, postingID, recruiterID uuid.UUID) (*domain.RecruiterGoal, error) {
	if _, err := s.store.JobPostingMeta(ctx, postingID, recruiterID); err != nil {
		return nil, err
	}
	g, err := s.store.GetRecruiterGoal(ctx, postingID, recruiterID)
	if err != nil || g == nil {
		return g, err
	}
	enrichEffectiveFunnelTargets(g)
	return g, nil
}

func (s *Service) UpsertRecruiterGoal(ctx context.Context, postingID, recruiterID uuid.UUID, in domain.UpsertRecruiterGoalInput) (domain.RecruiterGoal, error) {
	if _, err := s.store.JobPostingMeta(ctx, postingID, recruiterID); err != nil {
		return domain.RecruiterGoal{}, err
	}
	if in.TargetHires < 1 {
		return domain.RecruiterGoal{}, apperror.New(apperror.CodeValidation, "target_hires must be at least 1")
	}
	if in.TargetDeadline == "" {
		return domain.RecruiterGoal{}, apperror.New(apperror.CodeValidation, "target_deadline is required")
	}
	if in.MinScoreThreshold == 0 {
		in.MinScoreThreshold = domain.DefaultRecruiterMinScore
	}
	if in.MinScoreThreshold < 1 || in.MinScoreThreshold > 100 {
		return domain.RecruiterGoal{}, apperror.New(apperror.CodeValidation, "min_score_threshold must be between 1 and 100")
	}
	g, err := s.store.UpsertRecruiterGoal(ctx, postingID, recruiterID, in)
	if err != nil {
		return domain.RecruiterGoal{}, err
	}
	enrichEffectiveFunnelTargets(&g)
	return g, nil
}

func (s *Service) DeleteRecruiterGoal(ctx context.Context, postingID, recruiterID uuid.UUID) error {
	if _, err := s.store.JobPostingMeta(ctx, postingID, recruiterID); err != nil {
		return err
	}
	return s.store.DeleteRecruiterGoal(ctx, postingID, recruiterID)
}

func (s *Service) JobPostingIntelligence(ctx context.Context, postingID, recruiterID uuid.UUID) (domain.JobPostingIntelligence, error) {
	meta, err := s.store.JobPostingMeta(ctx, postingID, recruiterID)
	if err != nil {
		return domain.JobPostingIntelligence{}, err
	}
	goal, err := s.store.GetRecruiterGoal(ctx, postingID, recruiterID)
	if err != nil {
		return domain.JobPostingIntelligence{}, err
	}
	minScore := domain.DefaultRecruiterMinScore
	if goal != nil {
		enrichEffectiveFunnelTargets(goal)
		minScore = goal.MinScoreThreshold
	}

	funnel, err := s.store.JobPostingFunnel(ctx, postingID, meta.ErasedInterviews, minScore)
	if err != nil {
		return domain.JobPostingIntelligence{}, err
	}
	qHealth, err := s.store.AnonymizedQuestionHealth(ctx, postingID)
	if err != nil {
		return domain.JobPostingIntelligence{}, err
	}
	scores, err := s.store.JobPostingScores(ctx, postingID)
	if err != nil {
		return domain.JobPostingIntelligence{}, err
	}

	now := s.now()
	pacing := computeRecruiterPacing(meta, goal, funnel, now)
	forecast := computeSlotForecast(meta, goal, funnel)
	suggestions := buildRecruiterSuggestions(meta, goal, funnel, pacing, forecast, qHealth)

	return domain.JobPostingIntelligence{
		JobPostingID:      meta.ID,
		Title:             meta.Title,
		Status:            meta.Status,
		Goal:              goal,
		Funnel:            funnel,
		Pacing:            pacing,
		SlotForecast:      forecast,
		ScoreDistribution: nonNilSlice(scores),
		QuestionHealth:    nonNilSlice(qHealth),
		Suggestions:       nonNilSlice(suggestions),
	}, nil
}

// enrichEffectiveFunnelTargets projects upper funnel targets from target_hires unless explicitly overridden.
func enrichEffectiveFunnelTargets(g *domain.RecruiterGoal) {
	if g == nil {
		return
	}
	effQual := int32(math.Ceil(float64(g.TargetHires) * 2.5))
	if g.TargetQualified != nil && *g.TargetQualified > 0 {
		effQual = *g.TargetQualified
	}
	effInt := int32(math.Ceil(float64(effQual) / 0.35))
	if g.TargetInterviewed != nil && *g.TargetInterviewed > 0 {
		effInt = *g.TargetInterviewed
	}
	effApp := int32(math.Ceil(float64(effInt) / 0.40))
	if g.TargetApplications != nil && *g.TargetApplications > 0 {
		effApp = *g.TargetApplications
	}
	g.EffectiveQualified = effQual
	g.EffectiveInterviewed = effInt
	g.EffectiveApplications = effApp
}

func computeRecruiterPacing(meta repository.JobPostingMeta, goal *domain.RecruiterGoal, funnel domain.FunnelCounts, now time.Time) domain.RecruiterPacing {
	p := domain.RecruiterPacing{
		Status: "no_goal",
	}
	if goal == nil {
		return p
	}
	// Guardrail ([H5]): unpublished or draft/pending/rejected postings must not fire pacing alarms.
	if meta.PublishedAt == nil || (meta.Status != "open" && meta.Status != "intake_closed" && meta.Status != "closed") {
		p.Status = "too_early"
		return p
	}
	start := *meta.PublishedAt
	daysOpen := int32(math.Max(0, math.Floor(now.Sub(start).Hours()/24.0)))
	p.DaysOpen = daysOpen
	if goal.TargetHires > 0 {
		p.HiresProgressPct = int32(math.Min(100, math.Round(float64(funnel.Hired)/float64(goal.TargetHires)*100.0)))
	}
	deadline, err := time.Parse("2006-01-02", goal.TargetDeadline)
	if err == nil {
		daysRem := int32(math.Ceil(deadline.Sub(now.Truncate(24*time.Hour)).Hours() / 24.0))
		p.DaysRemaining = &daysRem
		totalDays := math.Max(1, deadline.Sub(start.Truncate(24*time.Hour)).Hours()/24.0)
		elapsed := math.Max(0, now.Sub(start).Hours()/24.0)
		p.TimeElapsedPct = int32(math.Min(100, math.Round(elapsed/totalDays*100.0)))
	}

	if funnel.Hired >= goal.TargetHires {
		p.Status = "achieved"
		return p
	}
	// Cold-start pacing guardrail ([S6]): do not fire pacing alarms during the first 3 days (<20% elapsed).
	if daysOpen < domain.RecruiterPacingMinDays && p.TimeElapsedPct < 20 {
		p.Status = "too_early"
		return p
	}
	// Compare pipeline progress (weighted: applications 30%, qualified 40%, hired 30%) against elapsed time.
	appPct := math.Min(1.0, float64(funnel.Applied)/math.Max(1, float64(goal.EffectiveApplications)))
	qualPct := math.Min(1.0, float64(funnel.Qualified)/math.Max(1, float64(goal.EffectiveQualified)))
	hirePct := math.Min(1.0, float64(funnel.Hired)/math.Max(1, float64(goal.TargetHires)))
	compositePct := (0.30*appPct + 0.40*qualPct + 0.30*hirePct) * 100.0

	elapsed := float64(p.TimeElapsedPct)
	switch {
	case compositePct >= elapsed*0.8:
		p.Status = "on_track"
	case compositePct >= elapsed*0.5:
		p.Status = "at_risk"
	default:
		p.Status = "behind"
	}
	return p
}

func computeSlotForecast(meta repository.JobPostingMeta, goal *domain.RecruiterGoal, funnel domain.FunnelCounts) domain.SlotForecast {
	totalSlots := int32(0)
	slotsPurchased := meta.InterviewSlot != nil && *meta.InterviewSlot > 0
	if meta.InterviewSlot != nil {
		totalSlots = *meta.InterviewSlot
	}
	// Include in-progress interviews to stay 100% consistent with CountConsumedInterviews ([H6]).
	consumed := funnel.Interviewed + funnel.InProgressCount
	remaining := totalSlots - consumed
	if remaining < 0 {
		remaining = 0
	}
	qualRate := 0.35
	usingDefault := true
	if funnel.CompletedCount >= domain.RecruiterMinSampleSize {
		qualRate = math.Max(funnel.QualificationRate, 0.05)
		usingDefault = false
	}

	var needed, shortfall int32
	if goal != nil && funnel.Qualified < goal.EffectiveQualified {
		stillNeededQual := goal.EffectiveQualified - funnel.Qualified
		needed = int32(math.Ceil(float64(stillNeededQual) / qualRate))
		if needed > remaining {
			shortfall = needed - remaining
		}
	}
	return domain.SlotForecast{
		SlotsPurchased:        slotsPurchased,
		TotalSlots:            totalSlots,
		ConsumedSlots:         consumed,
		RemainingSlots:        remaining,
		EstimatedSlotsNeeded:  needed,
		ShortfallSlots:        shortfall,
		UsedQualificationRate: qualRate,
		UsingDefaultRate:      usingDefault,
	}
}

func buildRecruiterSuggestions(
	meta repository.JobPostingMeta,
	goal *domain.RecruiterGoal,
	funnel domain.FunnelCounts,
	pacing domain.RecruiterPacing,
	forecast domain.SlotForecast,
	qHealth []domain.AnonymizedQuestionHealth,
) []domain.RecruiterSuggestion {
	var out []domain.RecruiterSuggestion

	if goal == nil {
		out = append(out, domain.RecruiterSuggestion{
			Code:       "set_hiring_goal",
			Severity:   "info",
			Title:      "Set a hiring goal for this posting",
			Detail:     "Add target hires and deadline to unlock funnel pacing and interview slot forecasts.",
			ActionType: "set_goal",
		})
	}

	// 1. CV Backlog (n >= 5 pending > 48h).
	if funnel.PendingCVOver48h >= domain.RecruiterMinSampleSize {
		out = append(out, domain.RecruiterSuggestion{
			Code:       "cv_backlog",
			Severity:   "warning",
			Title:      fmt.Sprintf("%d CVs waiting over 48 hours", funnel.PendingCVOver48h),
			Detail:     "Slow CV screening increases candidate drop-off. Review pending applications now.",
			Params:     map[string]any{"count": funnel.PendingCVOver48h},
			ActionType: "review_cvs",
		})
	}

	// 2. Time Limit Pressure (n >= 5 completed/timed_out interviews & >= 25% timed_out).
	if funnel.CompletedCount >= domain.RecruiterMinSampleSize && float64(funnel.TimedOutCount)/float64(funnel.CompletedCount) >= 0.25 {
		pct := int(math.Round(float64(funnel.TimedOutCount) / float64(funnel.CompletedCount) * 100))
		out = append(out, domain.RecruiterSuggestion{
			Code:       "time_limit_pressure",
			Severity:   "warning",
			Title:      fmt.Sprintf("%d%% of interviews timed out", pct),
			Detail:     "Consider increasing interview_duration or reducing core question count so candidates can finish.",
			Params:     map[string]any{"percent": pct},
			ActionType: "adjust_duration",
		})
	}

	// 3. Question Difficulty / Level Mismatch ([S8]: stopped_early >= 30% or avg_score < 45 with n >= 5).
	if funnel.CompletedCount >= domain.RecruiterMinSampleSize &&
		(float64(funnel.StoppedEarlyCount)/float64(funnel.CompletedCount) >= 0.30 || (funnel.AvgScore != nil && *funnel.AvgScore < 45)) {
		out = append(out, domain.RecruiterSuggestion{
			Code:       "difficulty_mismatch",
			Severity:   "critical",
			Title:      "High early-stop or low average score detected",
			Detail:     fmt.Sprintf("%d/%d interviews stopped early. Review CV screening criteria or question difficulty in the Question Bank.", funnel.StoppedEarlyCount, funnel.CompletedCount),
			Params:     map[string]any{"stopped": funnel.StoppedEarlyCount, "completed": funnel.CompletedCount},
			ActionType: "review_question_bank",
		})
	} else {
		for _, q := range qHealth {
			if q.SkipRate >= 0.35 {
				out = append(out, domain.RecruiterSuggestion{
					Code:       "high_skip_question",
					Severity:   "warning",
					Title:      fmt.Sprintf("A %s question has %.0f%% skip rate (n=%d)", q.Difficulty, q.SkipRate*100, q.SampleCount),
					Detail:     "Check whether the question wording is unclear or harder than the target seniority.",
					Params:     map[string]any{"difficulty": q.Difficulty, "percent": math.Round(q.SkipRate * 100), "samples": q.SampleCount},
					ActionType: "review_question_bank",
				})
				break
			}
		}
	}

	// 4. Slot Capacity Shortage.
	if forecast.ShortfallSlots > 0 {
		out = append(out, domain.RecruiterSuggestion{
			Code:       "slot_shortfall",
			Severity:   "warning",
			Title:      fmt.Sprintf("Estimated %d more interview slots needed", forecast.ShortfallSlots),
			Detail:     fmt.Sprintf("At %.0f%% qualification rate, you need ~%d more interviews (%d remaining slots) to reach %d qualified candidates.", forecast.UsedQualificationRate*100, forecast.EstimatedSlotsNeeded, forecast.RemainingSlots, goal.EffectiveQualified),
			Params:     map[string]any{"shortfall": forecast.ShortfallSlots, "percent": math.Round(forecast.UsedQualificationRate * 100), "needed": forecast.EstimatedSlotsNeeded, "remaining": forecast.RemainingSlots, "qualified": goal.EffectiveQualified},
			ActionType: "fund_slots",
		})
	}

	// 5. Decision Backlog.
	if goal != nil && funnel.Qualified >= goal.EffectiveQualified && funnel.Hired < goal.TargetHires {
		out = append(out, domain.RecruiterSuggestion{
			Code:       "decision_backlog",
			Severity:   "info",
			Title:      fmt.Sprintf("%d qualified candidates ready for decision", funnel.Qualified),
			Detail:     "You have reached your qualified candidate target. Review top candidates and finalize hiring decisions.",
			Params:     map[string]any{"count": funnel.Qualified},
			ActionType: "review_qualified",
		})
	}

	// 6. Low Top-of-Funnel (only after pacing guardrail passes).
	if goal != nil && pacing.Status != "too_early" && pacing.TimeElapsedPct >= 20 {
		expectedApps := float64(goal.EffectiveApplications) * (float64(pacing.TimeElapsedPct) / 100.0)
		if float64(funnel.Applied) < expectedApps*0.5 {
			hint, advice := "Share your job board link or broaden your requirements.", "share"
			if meta.SalaryMin == nil && meta.SalaryMax == nil {
				hint, advice = "Adding a clear salary range and trimming non-essential requirements typically improves application volume.", "salary"
			}
			out = append(out, domain.RecruiterSuggestion{
				Code:       "low_applications",
				Severity:   "warning",
				Title:      fmt.Sprintf("Applications behind pace (%d/%d)", funnel.Applied, goal.EffectiveApplications),
				Detail:     hint,
				Params:     map[string]any{"applied": funnel.Applied, "target": goal.EffectiveApplications, "advice": advice},
				ActionType: "improve_jd",
			})
		}
	}

	return out
}

// --- Per-Account Usage ---

// MaxUsageDays is the longest period the usage figures cover.
const MaxUsageDays = 366

// AccountUsage reads the usage of the period from (inclusive) to (exclusive). Without a period it is the last windowDays.
func (s *Service) AccountUsage(ctx context.Context, userID uuid.UUID, role string, windowDays int, period *domain.UsageWindow) (domain.AccountUsage, error) {
	window := domain.LastDays(clampWindowDays(windowDays))
	if period != nil {
		window = *period
		if !window.From.Before(window.To) || window.Days() > MaxUsageDays {
			return domain.AccountUsage{}, apperror.New(apperror.CodeValidation, fmt.Sprintf("from must be before to, at most %d days apart", MaxUsageDays))
		}
	}
	quotas, err := s.resolveQuotaState(ctx, userID)
	if err != nil {
		return domain.AccountUsage{}, err
	}

	out := domain.AccountUsage{
		WindowDays: window.Days(),
		Role:       role,
		Quotas:     buildQuotaItems(role, quotas),
	}
	switch role {
	case "recruiter":
		rec, err := s.store.RecruiterUsageStats(ctx, userID, window)
		if err != nil {
			return domain.AccountUsage{}, err
		}
		out.Recruiter = &rec
	default:
		cand, err := s.store.CandidateUsageStats(ctx, userID, window)
		if err != nil {
			return domain.AccountUsage{}, err
		}
		out.Candidate = &cand
	}
	return out, nil
}

func (s *Service) AdminAccountUsage(ctx context.Context, targetUserID uuid.UUID, windowDays int) (domain.AdminAccountUsage, error) {
	windowDays = clampWindowDays(windowDays)
	meta, err := s.store.AccountMeta(ctx, targetUserID)
	if err != nil {
		return domain.AdminAccountUsage{}, err
	}
	quotas, err := s.resolveQuotaState(ctx, targetUserID)
	if err != nil {
		return domain.AdminAccountUsage{}, err
	}
	aiStats, err := s.store.AdminAICostStats(ctx, targetUserID, windowDays)
	if err != nil {
		return domain.AdminAccountUsage{}, err
	}

	out := domain.AdminAccountUsage{
		UserID:               meta.ID,
		Role:                 meta.Role,
		PlanTier:             meta.PlanTier,
		WindowDays:           windowDays,
		BilledCallsWindow:    aiStats.BilledCallsWindow,
		ActorCallsWindow:     aiStats.ActorCallsWindow,
		BilledCostUSD:        aiStats.BilledCostUSD,
		AllTimeCostUSD:       aiStats.AllTimeCostUSD,
		UnpricedCallsWindow:  aiStats.UnpricedCallsWindow,
		UnpricedCallsAllTime: aiStats.UnpricedCallsAllTime,
		CoinsDeposited:       aiStats.CoinsDeposited,
		CoinsSpent:           aiStats.CoinsSpent,
		ByTask:               nonNilSlice(aiStats.ByTask),
		Quotas:               buildQuotaItems(meta.Role, quotas),
	}
	switch meta.Role {
	case "recruiter":
		rec, err := s.store.RecruiterUsageStats(ctx, targetUserID, domain.LastDays(windowDays))
		if err != nil {
			return domain.AdminAccountUsage{}, err
		}
		out.Recruiter = &rec
	case "candidate":
		cand, err := s.store.CandidateUsageStats(ctx, targetUserID, domain.LastDays(windowDays))
		if err != nil {
			return domain.AdminAccountUsage{}, err
		}
		out.Candidate = &cand
	}
	return out, nil
}

func buildQuotaItems(role string, q repository.QuotaState) []domain.QuotaItem {
	items := []domain.QuotaItem{
		{Key: "daily_ai_actions", Label: "Daily AI Actions", Used: q.DailyAIUsed, Limit: q.DailyAILimit},
	}
	if role == "recruiter" {
		items = append(items,
			domain.QuotaItem{Key: "active_job_postings", Label: "Active Job Postings", Used: q.ActivePostingsUsed, Limit: q.MaxActivePostingsLimit},
			domain.QuotaItem{Key: "reusable_question_bank", Label: "Reusable Question Bank", Used: q.ReusableQuestionsUsed, Limit: q.ReusableQuestionsLimit},
		)
	}
	return items
}

func clampWindowDays(days int) int {
	switch {
	case days <= 0:
		return 30
	case days > 365:
		return 365
	default:
		return days
	}
}

func nonNilSlice[T any](in []T) []T {
	if in == nil {
		return []T{}
	}
	return in
}
