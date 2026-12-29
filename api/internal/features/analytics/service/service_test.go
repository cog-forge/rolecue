package service

import (
	"context"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/analytics/domain"
	"github.com/cog-forge/rolecue/api/internal/features/analytics/repository"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type fakeStore struct {
	usageWindow   domain.UsageWindow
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
	videoRaw    repository.VideoTimelineRaw
	auditCalls  int
	auditErr    error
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
func (f *fakeStore) CandidateUsageStats(_ context.Context, _ uuid.UUID, window domain.UsageWindow) (domain.CandidateUsage, error) {
	f.usageWindow = window
	return f.candUsage, nil
}
func (f *fakeStore) RecruiterUsageStats(_ context.Context, _ uuid.UUID, _ domain.UsageWindow) (domain.RecruiterUsage, error) {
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
	return f.videoRaw, nil
}
func (f *fakeStore) RecordVideoAnalysisAccess(_ context.Context, _, _, _ uuid.UUID) error {
	f.auditCalls++
	return f.auditErr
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
	// The page writes a check in the reader's language from its code and these values.
	for _, check := range pf.Checks {
		switch check.Code {
		case "incomplete_grading":
			if check.Params["count"] != int32(1) {
				t.Errorf("params of %s = %v", check.Code, check.Params)
			}
		case "jd_requirement_inflation":
			if check.Params["count"] != int32(11) || check.Params["max"] != int32(8) || check.Params["level"] != "Junior" {
				t.Errorf("params of %s = %v", check.Code, check.Params)
			}
		}
	}

	// A complete posting is ready; without either salary amount it cannot be submitted.
	low, high := int32(1000), int32(2000)
	complete := repository.PreFlightRaw{SeniorityLevel: "junior", RequiredSkillCount: 3, TotalQuestionCount: 6, DistinctDifficulty: 2, SalaryMin: &low, SalaryMax: &high}
	if pf := evaluatePreFlight(complete); !pf.ReadyToSubmit || pf.ReadinessScore != 100 {
		t.Errorf("a complete posting is not ready: %+v", pf)
	}
	complete.SalaryMax = nil
	if pf := evaluatePreFlight(complete); pf.ReadyToSubmit {
		t.Errorf("a posting without a maximum salary is ready: %+v", pf)
	}

	// 3. Multimodal Video Question-Timeline Overlay (including null-timestamp events staying unaligned)
	t0 := time.Date(2026, 12, 13, 10, 0, 0, 0, time.UTC)
	q1At := t0.Add(10 * time.Second)
	q2At := t0.Add(70 * time.Second)
	compAt := t0.Add(150 * time.Second)
	evStart := int64(85000)
	evEnd := int64(92000)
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
			{Type: "LOOKING_AWAY", StartMs: &evStart, EndMs: &evEnd, Evidence: "Looked right"},
			{Type: "GENERAL_NOTE", StartMs: nil, EndMs: nil, Evidence: "No timestamp"},
		},
	})
	if !tl.ClockExact || len(tl.Chapters) != 2 || len(tl.Chapters[1].Events) != 1 || len(tl.Chapters[0].Events) != 0 || len(tl.UnalignedEvents) != 1 {
		t.Fatalf("expected exact clock, 1 event on Q2, 0 on Q1, 1 unaligned null-timestamp event, got %+v", tl)
	}

	// 4. Fail-closed video_analysis_view audit check
	store := &fakeStore{
		videoRaw: repository.VideoTimelineRaw{
			ApplicationID:  uuid.New(),
			InterviewID:    uuid.New(),
			StartedAt:      t0,
			AnalysisStatus: "succeeded",
		},
	}
	svc := NewService(store)
	if _, err := svc.ApplicationVideoTimeline(context.Background(), uuid.New(), store.videoRaw.ApplicationID, uuid.New()); err != nil {
		t.Fatalf("expected timeline ok, got %v", err)
	}
	if store.auditCalls != 1 {
		t.Fatalf("expected 1 video_analysis_view audit call, got %d", store.auditCalls)
	}
	store.auditErr = context.DeadlineExceeded
	if _, err := svc.ApplicationVideoTimeline(context.Background(), uuid.New(), store.videoRaw.ApplicationID, uuid.New()); err == nil {
		t.Fatalf("expected fail-closed error when audit write fails")
	}
}

func TestReusableQuestionCalibrationGuardrails(t *testing.T) {
	lowScore := 40.0
	lowStd := 5.5
	repRate := 0.35
	p50 := int32(12000)
	q1 := calibrateReusableQuestion(repository.ReusableQuestionRaw{
		ReusableQuestionID: uuid.New(), Difficulty: "medium", SampleCount: 4, CandidateCount: 4, AvgScore: &lowScore,
	})
	if q1.Status != "insufficient_data" || len(q1.CalibrationTags) != 0 {
		t.Fatalf("n < 5 must be insufficient_data, got %+v", q1)
	}

	// Privacy threshold per metric: 6 distinct candidates answered, but only 1 has thinking/repeat telemetry.
	qPrivacy := calibrateReusableQuestion(repository.ReusableQuestionRaw{
		ReusableQuestionID: uuid.New(), Difficulty: "medium",
		SampleCount: 6, CandidateCount: 6, ScoredCandidateCount: 6,
		RepeatCandidateCount: 1, ThinkingCandidateCount: 1,
		AvgScore: &lowScore, RepeatRate: &repRate, P50ThinkingMs: &p50,
	})
	if qPrivacy.RepeatRate != nil || qPrivacy.P50ThinkingMs != nil {
		t.Fatalf("metrics with < 5 distinct candidates must be suppressed, got %+v", qPrivacy)
	}

	q2 := calibrateReusableQuestion(repository.ReusableQuestionRaw{
		ReusableQuestionID: uuid.New(), Difficulty: "medium",
		SampleCount: 18, CandidateCount: 18, ScoredCandidateCount: 18,
		RepeatCandidateCount: 10, ThinkingCandidateCount: 10,
		AvgScore: &lowScore, ScoreStddev: &lowStd, SkipRate: 0.4, RepeatRate: &repRate, P50ThinkingMs: &p50,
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

	slots := int32(10)
	store := &fakeStore{
		postingMeta: repository.JobPostingMeta{
			ID:               postingID,
			RecruiterID:      recID,
			Title:            "Senior Go Engineer",
			Status:           "open",
			PublishedAt:      &pub,
			CreatedAt:        pub,
			InterviewSlot:    &slots,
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

func TestSlotForecastNullableAndZeroPassFloor(t *testing.T) {
	goal := &domain.RecruiterGoal{EffectiveQualified: 5}
	// Pending posting with NULL interview_slot must not fail and must report SlotsPurchased=false.
	fNil := computeSlotForecast(repository.JobPostingMeta{InterviewSlot: nil}, goal, domain.FunnelCounts{
		CompletedCount: 10, Qualified: 0, QualificationRate: 0,
	})
	if fNil.SlotsPurchased || fNil.TotalSlots != 0 {
		t.Fatalf("expected SlotsPurchased=false & TotalSlots=0, got %+v", fNil)
	}
	// With n=10 completed and 0 qualified, must use 5% floor (not 35% default).
	if fNil.UsingDefaultRate || fNil.UsedQualificationRate != 0.05 || fNil.EstimatedSlotsNeeded != 100 {
		t.Fatalf("expected 5%% floor (100 slots needed) when 0/10 qualified, got %+v", fNil)
	}
}

func TestAccountUsagePeriod(t *testing.T) {
	store := &fakeStore{}
	svc := NewService(store)
	from := time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)
	period := domain.UsageWindow{From: from, To: from.AddDate(0, 0, 7)}
	usage, err := svc.AccountUsage(context.Background(), uuid.New(), "candidate", 30, &period)
	if err != nil || usage.WindowDays != 7 || store.usageWindow != period {
		t.Fatalf("usage = %+v window = %+v err = %v, want the 7 days asked for", usage, store.usageWindow, err)
	}
	for name, bad := range map[string]domain.UsageWindow{
		"reversed": {From: period.To, To: period.From},
		"too long": {From: from, To: from.AddDate(0, 0, MaxUsageDays+1)},
	} {
		if _, err := svc.AccountUsage(context.Background(), uuid.New(), "candidate", 30, &bad); !apperror.IsCode(err, apperror.CodeValidation) {
			t.Errorf("%s: err = %v, want a validation error", name, err)
		}
	}
	usage, err = svc.AccountUsage(context.Background(), uuid.New(), "candidate", 14, nil)
	if err != nil || usage.WindowDays != 14 || store.usageWindow.Days() != 14 {
		t.Fatalf("usage = %+v err = %v, want the last 14 days", usage, err)
	}
}

type fakeEntitlementReader struct {
	limit int64
}

func (f fakeEntitlementReader) Int(_ context.Context, _ uuid.UUID, _ string) (int64, string, error) {
	return f.limit, "override", nil
}

func TestAccountUsageUsesEntitlementReaderForQuestionBankLimit(t *testing.T) {
	store := &fakeStore{
		accountMeta: repository.AccountMeta{ID: uuid.New(), Role: "recruiter", PlanTier: "standard"},
		quotaState:  repository.QuotaState{ReusableQuestionsUsed: 42, ReusableQuestionsLimit: 100},
	}
	svc := NewService(store)
	svc.SetEntitlementReader(fakeEntitlementReader{limit: 250})

	usage, err := svc.AccountUsage(context.Background(), store.accountMeta.ID, "recruiter", 30, nil)
	if err != nil {
		t.Fatalf("AccountUsage err = %v", err)
	}
	var gotLimit int64
	for _, q := range usage.Quotas {
		if q.Key == "reusable_question_bank" {
			gotLimit = q.Limit
		}
	}
	if gotLimit != 250 {
		t.Fatalf("AccountUsage reusable_question_bank limit = %d, want 250", gotLimit)
	}

	adminUsage, err := svc.AdminAccountUsage(context.Background(), store.accountMeta.ID, 30)
	if err != nil {
		t.Fatalf("AdminAccountUsage err = %v", err)
	}
	gotLimit = 0
	for _, q := range adminUsage.Quotas {
		if q.Key == "reusable_question_bank" {
			gotLimit = q.Limit
		}
	}
	if gotLimit != 250 {
		t.Fatalf("AdminAccountUsage reusable_question_bank limit = %d, want 250", gotLimit)
	}
}
