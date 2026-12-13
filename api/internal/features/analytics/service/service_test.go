package service

import (
	"context"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/analytics/domain"
	"github.com/cog-forge/rolecue/api/internal/features/analytics/repository"
	"github.com/google/uuid"
)

type fakeStore struct {
	roleMeta      repository.RoleProfileMeta
	candidateGoal *domain.CandidateGoal
	candidateSnap repository.CandidatePracticeSnapshot

	postingMeta   repository.JobPostingMeta
	recruiterGoal *domain.RecruiterGoal
	funnel        domain.FunnelCounts
	qHealth       []domain.AnonymizedQuestionHealth

	accountMeta repository.AccountMeta
	quotaState  repository.QuotaState
	candUsage   domain.CandidateUsage
	recUsage    domain.RecruiterUsage
	adminAI     repository.AdminAICostSnapshot
}

func (f *fakeStore) RoleProfileMeta(_ context.Context, _, _ uuid.UUID) (repository.RoleProfileMeta, error) {
	return f.roleMeta, nil
}
func (f *fakeStore) ListCandidateRoleProfiles(_ context.Context, _ uuid.UUID) ([]repository.RoleProfileMeta, error) {
	return []repository.RoleProfileMeta{f.roleMeta}, nil
}
func (f *fakeStore) GetCandidateGoal(_ context.Context, _, _ uuid.UUID) (*domain.CandidateGoal, error) {
	return f.candidateGoal, nil
}
func (f *fakeStore) UpsertCandidateGoal(_ context.Context, id, _ uuid.UUID, in domain.UpsertCandidateGoalInput) (domain.CandidateGoal, error) {
	g := domain.CandidateGoal{
		RoleProfileID:        id,
		WeeklySessionsTarget: in.WeeklySessionsTarget,
		TargetScore:          in.TargetScore,
		TargetDate:           in.TargetDate,
		PriorityItemIDs:      in.PriorityItemIDs,
	}
	f.candidateGoal = &g
	return g, nil
}
func (f *fakeStore) DeleteCandidateGoal(_ context.Context, _, _ uuid.UUID) error {
	f.candidateGoal = nil
	return nil
}
func (f *fakeStore) ValidatePriorityItemIDs(_ context.Context, _ uuid.UUID, _ []uuid.UUID) error {
	return nil
}
func (f *fakeStore) CandidatePracticeSnapshot(_ context.Context, _ uuid.UUID, _ []uuid.UUID, _ float64) (repository.CandidatePracticeSnapshot, error) {
	return f.candidateSnap, nil
}
func (f *fakeStore) InterviewDelta(_ context.Context, _, _ uuid.UUID) (domain.InterviewDelta, error) {
	return domain.InterviewDelta{}, nil
}
func (f *fakeStore) JobPostingMeta(_ context.Context, _, _ uuid.UUID) (repository.JobPostingMeta, error) {
	return f.postingMeta, nil
}
func (f *fakeStore) GetRecruiterGoal(_ context.Context, _, _ uuid.UUID) (*domain.RecruiterGoal, error) {
	return f.recruiterGoal, nil
}
func (f *fakeStore) UpsertRecruiterGoal(_ context.Context, id, _ uuid.UUID, in domain.UpsertRecruiterGoalInput) (domain.RecruiterGoal, error) {
	g := domain.RecruiterGoal{
		JobPostingID:       id,
		TargetHires:        in.TargetHires,
		TargetDeadline:     in.TargetDeadline,
		MinScoreThreshold:  in.MinScoreThreshold,
		TargetApplications: in.TargetApplications,
		TargetInterviewed:  in.TargetInterviewed,
		TargetQualified:    in.TargetQualified,
	}
	f.recruiterGoal = &g
	return g, nil
}
func (f *fakeStore) DeleteRecruiterGoal(_ context.Context, _, _ uuid.UUID) error {
	f.recruiterGoal = nil
	return nil
}
func (f *fakeStore) JobPostingFunnel(_ context.Context, _ uuid.UUID, _ int32, _ float64) (domain.FunnelCounts, error) {
	return f.funnel, nil
}
func (f *fakeStore) AnonymizedQuestionHealth(_ context.Context, _ uuid.UUID) ([]domain.AnonymizedQuestionHealth, error) {
	return f.qHealth, nil
}
func (f *fakeStore) JobPostingScores(_ context.Context, _ uuid.UUID) ([]float64, error) {
	return []float64{55, 68, 72, 81, 88}, nil
}
func (f *fakeStore) AccountMeta(_ context.Context, _ uuid.UUID) (repository.AccountMeta, error) {
	return f.accountMeta, nil
}
func (f *fakeStore) QuotaState(_ context.Context, _ uuid.UUID) (repository.QuotaState, error) {
	return f.quotaState, nil
}
func (f *fakeStore) CandidateUsageStats(_ context.Context, _ uuid.UUID, _ int) (domain.CandidateUsage, error) {
	return f.candUsage, nil
}
func (f *fakeStore) RecruiterUsageStats(_ context.Context, _ uuid.UUID, _ int) (domain.RecruiterUsage, error) {
	return f.recUsage, nil
}
func (f *fakeStore) AdminAICostStats(_ context.Context, _ uuid.UUID, _ int) (repository.AdminAICostSnapshot, error) {
	return f.adminAI, nil
}
func (f *fakeStore) ReusableBankCalibrationRaw(_ context.Context, _ uuid.UUID) ([]repository.ReusableQuestionRaw, error) {
	return nil, nil
}
func (f *fakeStore) AdminUnitEconomicsData(_ context.Context, windowDays int) (domain.AdminUnitEconomics, error) {
	return domain.AdminUnitEconomics{WindowDays: windowDays}, nil
}
func (f *fakeStore) AdminAnomaliesData(_ context.Context, _ time.Time) ([]domain.OperationalAnomaly, error) {
	return nil, nil
}
func (f *fakeStore) AdminVoiceHealthData(_ context.Context, windowDays int) (domain.AdminVoiceHealth, error) {
	return domain.AdminVoiceHealth{WindowDays: windowDays}, nil
}
func (f *fakeStore) CandidateDepthAndTraps(_ context.Context, _ uuid.UUID) (repository.FollowUpRecoveryRaw, []domain.ZeroPointTrap, error) {
	return repository.FollowUpRecoveryRaw{}, nil, nil
}
func (f *fakeStore) JobPostingPreFlightRaw(_ context.Context, _, _ uuid.UUID) (repository.PreFlightRaw, error) {
	return repository.PreFlightRaw{}, nil
}
func (f *fakeStore) ApplicationVideoTimelineData(_ context.Context, _, _, _ uuid.UUID) (repository.VideoTimelineRaw, error) {
	return repository.VideoTimelineRaw{}, nil
}

func TestPhase3FollowUpRecoveryPreFlightAndVideoTimeline(t *testing.T) {
	// 1. Follow-up Recovery diagnosis
	rec := computeFollowUpRecovery(repository.FollowUpRecoveryRaw{FollowUpQuestionCount: 5, RecoveredCount: 4})
	if rec == nil || rec.Diagnosis != "structuring_gap" {
		t.Fatalf("expected structuring_gap, got %+v", rec)
	}
	recDepth := computeFollowUpRecovery(repository.FollowUpRecoveryRaw{FollowUpQuestionCount: 5, RecoveredCount: 1})
	if recDepth == nil || recDepth.Diagnosis != "depth_gap" {
		t.Fatalf("expected depth_gap, got %+v", recDepth)
	}

	// 2. Pre-Flight Moderation Readiness + JD Inflation Detector
	pf := evaluatePreFlight(repository.PreFlightRaw{
		JobPostingID:       uuid.New(),
		SeniorityLevel:     "Junior",
		RequiredSkillCount: 11, // > 8 recommended for Junior
		TotalQuestionCount: 6,
		IncompleteGrading:  1,
		DistinctDifficulty: 1,
	})
	if pf.ReadyToSubmit || pf.RecommendedMaxRequired != 8 {
		t.Fatalf("expected not ready and maxReq=8 for Junior, got %+v", pf)
	}

	// 3. Multimodal Video Question-Timeline Overlay
	t0 := time.Date(2026, 12, 13, 10, 0, 0, 0, time.UTC)
	q1At := t0.Add(10 * time.Second)
	q2At := t0.Add(70 * time.Second)
	compAt := t0.Add(150 * time.Second)
	tl := buildVideoTimeline(repository.VideoTimelineRaw{
		ApplicationID:      uuid.New(),
		InterviewID:        uuid.New(),
		StartedAt:          t0,
		RecordingStartedAt: &t0,
		CompletedAt:        &compAt,
		AnalysisStatus:     "succeeded",
		Questions: []repository.VideoTimelineQuestionRaw{
			{Position: 1, CoreQuestionID: uuid.New(), QuestionText: "Q1", Difficulty: "easy", AskedAt: &q1At},
			{Position: 2, CoreQuestionID: uuid.New(), QuestionText: "Q2", Difficulty: "hard", AskedAt: &q2At},
		},
		Events: []domain.VideoTimelineEvent{
			{Type: "LOOKING_AWAY", StartMs: 85000, EndMs: 92000, Evidence: "Looked right"},
		},
	})
	if !tl.ClockExact || len(tl.Chapters) != 2 || len(tl.Chapters[1].Events) != 1 {
		t.Fatalf("expected exact clock and 1 event on Q2, got %+v", tl)
	}
}

func TestReusableQuestionCalibrationGuardrails(t *testing.T) {
	lowScore := 40.0
	lowStd := 5.5
	q1 := calibrateReusableQuestion(repository.ReusableQuestionRaw{
		ReusableQuestionID: uuid.New(), Difficulty: "medium", SampleCount: 4, AvgScore: &lowScore,
	})
	if q1.Status != "insufficient_data" || len(q1.CalibrationTags) != 0 {
		t.Fatalf("n < 5 must be insufficient_data, got %+v", q1)
	}

	q2 := calibrateReusableQuestion(repository.ReusableQuestionRaw{
		ReusableQuestionID: uuid.New(), Difficulty: "medium", SampleCount: 18,
		AvgScore: &lowScore, ScoreStddev: &lowStd, SkipRate: 0.4, RepeatRate: 0.35,
	})
	if q2.Status != "ready" {
		t.Fatalf("n=18 must be ready, got %+v", q2)
	}
	wantTags := map[string]bool{"too_hard": true, "unclear_wording": true, "low_discrimination": true}
	for _, tag := range q2.CalibrationTags {
		delete(wantTags, tag)
	}
	if len(wantTags) != 0 {
		t.Fatalf("missing calibration tags %v in %v", wantTags, q2.CalibrationTags)
	}
}

func TestCandidateColdStartTiersAndReflexGuardrail(t *testing.T) {
	rpID := uuid.New()
	candID := uuid.New()
	topicID := uuid.New()
	avg := 82.0
	thinkMs := int32(30000)

	store := &fakeStore{
		roleMeta: repository.RoleProfileMeta{ID: rpID, CandidateID: candID, Title: "Backend Go"},
	}
	svc := NewService(store)

	// Tier 0: 0 sessions -> diagnostic baseline, no reflex or trend.
	ins0, err := svc.CandidateRoleInsights(context.Background(), rpID, candID)
	if err != nil {
		t.Fatalf("tier 0 err = %v", err)
	}
	if ins0.Tier != 0 || ins0.Reflex != nil || len(ins0.MetricTrend) != 0 {
		t.Fatalf("tier 0 unexpected: tier=%d reflex=%v trend=%d", ins0.Tier, ins0.Reflex, len(ins0.MetricTrend))
	}
	if len(ins0.Recommendations) == 0 || ins0.Recommendations[0].Code != "diagnostic_baseline" {
		t.Fatalf("tier 0 should recommend diagnostic_baseline, got %+v", ins0.Recommendations)
	}

	// Tier 1: 2 sessions -> focus topic + off_focus coaching, still hides reflex.
	lowTopic := 55.0
	store.candidateSnap = repository.CandidatePracticeSnapshot{
		CompletedSessions: 2,
		LatestAvgScore:    &avg,
		TopicGaps:         []domain.RoadmapTopicGap{{ItemID: topicID, Title: "Concurrency", Priority: true, Status: "in_progress", AvgScore: &lowTopic, QuestionCount: 2}},
		Reflex:            domain.ReflexSummary{VoiceTurnCount: 10, MedianThinkingMs: &thinkMs, OffFocusQuestions: 2},
	}
	ins1, err := svc.CandidateRoleInsights(context.Background(), rpID, candID)
	if err != nil {
		t.Fatalf("tier 1 err = %v", err)
	}
	if ins1.Tier != 1 || ins1.Reflex != nil {
		t.Fatalf("tier 1 unexpected: tier=%d reflex=%v", ins1.Tier, ins1.Reflex)
	}
	if ins1.Recommendations[0].FocusItemID == nil || *ins1.Recommendations[0].FocusItemID != topicID {
		t.Fatalf("tier 1 should prioritize weak priority topic, got %+v", ins1.Recommendations[0])
	}

	// Tier 2: >=3 sessions & >=15 voice turns -> unlocks reflex + slow_reflex_high_knowledge.
	store.candidateSnap.CompletedSessions = 4
	store.candidateSnap.Reflex.VoiceTurnCount = 18
	store.candidateSnap.Reflex.AvgRetakeCount = 2.5
	ins2, err := svc.CandidateRoleInsights(context.Background(), rpID, candID)
	if err != nil {
		t.Fatalf("tier 2 err = %v", err)
	}
	if ins2.Tier != 2 || ins2.Reflex == nil {
		t.Fatalf("tier 2 should unlock reflex: tier=%d reflex=%v", ins2.Tier, ins2.Reflex)
	}
	foundReflexRec := false
	for _, r := range ins2.Recommendations {
		if r.Code == "slow_reflex_high_knowledge" {
			foundReflexRec = true
		}
	}
	if !foundReflexRec {
		t.Fatalf("expected slow_reflex_high_knowledge recommendation, got %+v", ins2.Recommendations)
	}
}

func TestRecruiterAutoFunnelGuardrailsAndErasedSlots(t *testing.T) {
	postingID := uuid.New()
	recID := uuid.New()
	now := time.Date(2026, 12, 13, 12, 0, 0, 0, time.UTC)
	pub := now.AddDate(0, 0, -10)

	store := &fakeStore{
		postingMeta: repository.JobPostingMeta{
			ID:               postingID,
			RecruiterID:      recID,
			Title:            "Senior Go Engineer",
			Status:           "open",
			PublishedAt:      &pub,
			CreatedAt:        pub,
			InterviewSlot:    10,
			ErasedInterviews: 2,
		},
		recruiterGoal: &domain.RecruiterGoal{
			JobPostingID:      postingID,
			TargetHires:       2,
			TargetDeadline:    now.AddDate(0, 0, 20).Format("2006-01-02"),
			MinScoreThreshold: 75,
		},
		funnel: domain.FunnelCounts{
			Applied:           10,
			CVApproved:        8,
			Interviewed:       8, // 6 completed + 2 erased
			ErasedInterviews:  2,
			CompletedCount:    6,
			Qualified:         1,
			Hired:             0,
			TimedOutCount:     2, // 33% >= 25%
			StoppedEarlyCount: 2, // 33% >= 30%
			QualificationRate: 1.0 / 6.0,
		},
	}
	svc := NewService(store)
	svc.now = func() time.Time { return now }

	intel, err := svc.JobPostingIntelligence(context.Background(), postingID, recID)
	if err != nil {
		t.Fatalf("intelligence err = %v", err)
	}
	// Auto-funnel for target_hires=2: qualified=5, interviewed=15, applications=38.
	if intel.Goal.EffectiveQualified != 5 || intel.Goal.EffectiveInterviewed != 15 || intel.Goal.EffectiveApplications != 38 {
		t.Fatalf("auto-funnel mismatch: %+v", intel.Goal)
	}
	// Remaining slots must account for erased_interviews (10 - 8 = 2).
	if intel.SlotForecast.RemainingSlots != 2 || intel.SlotForecast.ShortfallSlots <= 0 {
		t.Fatalf("slot forecast mismatch: %+v", intel.SlotForecast)
	}
	if len(intel.ScoreDistribution) != 5 {
		t.Fatalf("expected score distribution of 5 scores, got %d", len(intel.ScoreDistribution))
	}
	// Draft posting (PublishedAt == nil) must stay too_early even if created 10 days ago.
	store.postingMeta.PublishedAt = nil
	store.postingMeta.Status = "pending"
	draftIntel, err := svc.JobPostingIntelligence(context.Background(), postingID, recID)
	if err != nil {
		t.Fatalf("draft intelligence err = %v", err)
	}
	if draftIntel.Pacing.Status != "too_early" {
		t.Fatalf("unpublished posting pacing = %q, want too_early", draftIntel.Pacing.Status)
	}
	codes := map[string]bool{}
	for _, s := range intel.Suggestions {
		codes[s.Code] = true
	}
	for _, want := range []string{"time_limit_pressure", "difficulty_mismatch", "slot_shortfall"} {
		if !codes[want] {
			t.Fatalf("missing expected suggestion %q in %+v", want, intel.Suggestions)
		}
	}
}
