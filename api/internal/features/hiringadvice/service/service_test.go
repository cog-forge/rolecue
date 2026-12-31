package service

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	ed "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/features/hiringadvice/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

var (
	recruiterID   = uuid.New()
	postingID     = uuid.New()
	applicationID = uuid.New()
	interviewID   = uuid.New()
)

func num(v float64) *float64 { return &v }

type fakeRepo struct {
	target    Target
	targetErr error
	stored    *domain.Stored
	saves     int
	audits    int
	auditErr  error
}

func (f *fakeRepo) Target(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) (Target, error) {
	return f.target, f.targetErr
}

func (f *fakeRepo) RecordAccess(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) error {
	if f.auditErr == nil {
		f.audits++
	}
	return f.auditErr
}

func (f *fakeRepo) Get(context.Context, uuid.UUID) (*domain.Stored, error) { return f.stored, nil }

func (f *fakeRepo) Save(_ context.Context, s domain.Stored) (domain.Stored, error) {
	f.saves++
	if f.stored == nil {
		f.stored = &s
	}
	return *f.stored, nil
}

type fakeReports struct {
	report ed.Report
	err    error
	calls  int
}

func (f *fakeReports) Report(context.Context, uuid.UUID, string, uuid.UUID) (ed.Report, error) {
	f.calls++
	return f.report, f.err
}

type fakeAdvisor struct {
	decision                domain.Decision
	decideErr               error
	explanation             domain.Explanation
	explainErr              error
	decides, explains       int
	decideSeen, explainSeen domain.Evidence
}

func (f *fakeAdvisor) Decide(_ context.Context, e domain.Evidence) (domain.Decision, error) {
	f.decides++
	f.decideSeen = e
	return f.decision, f.decideErr
}

func (f *fakeAdvisor) Explain(_ context.Context, e domain.Evidence, _ domain.Decision) (domain.Explanation, error) {
	f.explains++
	f.explainSeen = e
	return f.explanation, f.explainErr
}

type fakeBudget struct {
	consumeErr         error
	consumed, released int
}

func (f *fakeBudget) Consume(context.Context, uuid.UUID) error {
	if f.consumeErr != nil {
		return f.consumeErr
	}
	f.consumed++
	return nil
}

func (f *fakeBudget) Release(context.Context, uuid.UUID) error { f.released++; return nil }

func completedReport() ed.Report {
	score := 82.5
	outcome := "complete"
	reason := "completed"
	summary := "Strong on design, thin on testing."
	return ed.Report{
		InterviewID: interviewID, Status: "completed", OverallScore: &score, EndReason: &reason, Summary: &summary,
		QuestionCount: 2,
		Scoring:       &ed.ReportScoring{Method: ed.ScoringMethodRubric, Outcome: &outcome, AssignedQuestions: 2, GradedQuestions: 2},
		Breakdown: []ed.ReportBreakdown{
			{Name: "Technical Accuracy", Score: num(90), Weight: num(60)},
			{Name: "Testing", Score: num(40), Weight: num(40)},
		},
		GradedQuestions: []ed.ReportGradedQuestion{{
			QuestionNumber: 1, Status: ed.QuestionGraded, Total: num(80),
			Criteria: []ed.ReportCriterion{{Name: "Names a trade-off", MetricName: "Technical Accuracy", Points: 3, MaxPoints: 4, Feedback: ptr("Named caching vs freshness.")}},
		}},
	}
}

func ptr(s string) *string { return &s }

type harness struct {
	repo    *fakeRepo
	reports *fakeReports
	advisor *fakeAdvisor
	budget  *fakeBudget
	svc     *Service
}

func newHarness(t *testing.T) *harness {
	t.Helper()
	h := &harness{
		repo:    &fakeRepo{target: Target{ApplicationStatus: "interviewed", PostingTitle: "Backend Engineer", InterviewID: &interviewID}},
		reports: &fakeReports{report: completedReport()},
		advisor: &fakeAdvisor{
			decision:    domain.Decision{Verdict: domain.VerdictHire, Confidence: 0.7349, Model: "clef-flash"},
			explanation: domain.Explanation{Summary: "Strong technical answers.", Strengths: []string{"Clear trade-offs."}, Concerns: []string{"Little testing."}},
		},
		budget: &fakeBudget{},
	}
	svc, err := New(h.repo, h.reports, h.advisor, h.budget)
	if err != nil {
		t.Fatal(err)
	}
	svc.now = func() time.Time { return time.Date(2026, 12, 6, 9, 0, 0, 0, time.UTC) }
	h.svc = svc
	return h
}

func code(err error) apperror.Code {
	var appErr *apperror.AppError
	if errors.As(err, &appErr) {
		return appErr.Code
	}
	return ""
}

func TestGenerateIsRecruiterOnly(t *testing.T) {
	h := newHarness(t)
	if _, err := h.svc.Generate(context.Background(), recruiterID, "candidate", postingID, applicationID); code(err) != apperror.CodeForbidden {
		t.Fatalf("candidate got %v, want FORBIDDEN", err)
	}
	if h.budget.consumed != 0 || h.advisor.decides != 0 {
		t.Fatal("a Candidate reached the budget or the models")
	}
}

func TestGenerateStoresAdviceFromTheDecisionAndTheWriter(t *testing.T) {
	h := newHarness(t)
	got, err := h.svc.Generate(context.Background(), recruiterID, "recruiter", postingID, applicationID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Verdict != domain.VerdictHire || got.Confidence != 0.73 || got.Summary != "Strong technical answers." ||
		got.ExplanationSource != domain.ExplainedByModel || got.Source != domain.SourceAI || got.ApplicationID != applicationID {
		t.Fatalf("advice = %+v, want a model-explained hire at 0.73", got)
	}
	if h.repo.saves != 1 || h.budget.consumed != 1 || h.budget.released != 0 || h.advisor.decides != 1 || h.advisor.explains != 1 {
		t.Fatalf("saves=%d consumed=%d released=%d decides=%d explains=%d, want one of each and no release",
			h.repo.saves, h.budget.consumed, h.budget.released, h.advisor.decides, h.advisor.explains)
	}
	e := h.advisor.decideSeen
	if e.PostingTitle != "Backend Engineer" || e.OverallScore != 82.5 || e.Outcome != "complete" || len(e.Metrics) != 2 ||
		len(e.Questions) != 1 || e.Questions[0].Criteria[0].Feedback != "Named caching vs freshness." || e.Summary == "" {
		t.Fatalf("evidence = %+v, want the report's scores and feedback", e)
	}
}

func TestGenerateReturnsStoredAdviceWithoutSpendingAnything(t *testing.T) {
	h := newHarness(t)
	h.repo.stored = &domain.Stored{Advice: domain.Advice{ApplicationID: applicationID, Verdict: domain.VerdictNoHire, Summary: "earlier"}}
	got, err := h.svc.Generate(context.Background(), recruiterID, "recruiter", postingID, applicationID)
	if err != nil || got.Summary != "earlier" {
		t.Fatalf("Generate() = %+v, %v, want the stored advice", got, err)
	}
	if h.budget.consumed != 0 || h.advisor.decides != 0 || h.reports.calls != 0 {
		t.Fatal("a repeat click spent budget or called a model")
	}
}

func TestGenerateGateErrorsSpendNothing(t *testing.T) {
	cases := []struct {
		name   string
		mutate func(*harness)
		want   apperror.Code
	}{
		{"application not found", func(h *harness) { h.repo.targetErr = domain.ErrApplicationNotFound }, apperror.CodeApplicationNotFound},
		{"already decided", func(h *harness) { h.repo.target.ApplicationStatus = "approved" }, apperror.CodeApplicationNotInterviewed},
		{"not yet interviewed", func(h *harness) { h.repo.target.ApplicationStatus = "interview_eligible" }, apperror.CodeApplicationNotInterviewed},
		{"no interview row", func(h *harness) { h.repo.target.InterviewID = nil }, apperror.CodeInterviewNotCompleted},
		{"evaluation pending", func(h *harness) { h.reports.report.Status = "pending" }, apperror.CodeInterviewNotCompleted},
		{"overall score withheld", func(h *harness) { h.reports.report.OverallScore = nil }, apperror.CodeInterviewNotCompleted},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := newHarness(t)
			tc.mutate(h)
			_, err := h.svc.Generate(context.Background(), recruiterID, "recruiter", postingID, applicationID)
			if code(err) != tc.want {
				t.Fatalf("Generate() = %v, want %s", err, tc.want)
			}
			if h.budget.consumed != 0 || h.advisor.decides != 0 || h.repo.saves != 0 {
				t.Fatalf("consumed=%d decides=%d saves=%d, want nothing spent or stored", h.budget.consumed, h.advisor.decides, h.repo.saves)
			}
		})
	}
}

func TestGenerateStopsWhenTheDailyBudgetIsSpent(t *testing.T) {
	h := newHarness(t)
	h.budget.consumeErr = apperror.New(apperror.CodeLLMBudgetExceeded, "budget")
	_, err := h.svc.Generate(context.Background(), recruiterID, "recruiter", postingID, applicationID)
	if code(err) != apperror.CodeLLMBudgetExceeded || h.advisor.decides != 0 {
		t.Fatalf("Generate() = %v, decides = %d, want LLM_BUDGET_EXCEEDED before any model call", err, h.advisor.decides)
	}
}

func TestGenerateFailedDecisionReleasesTheBudgetAndStoresNothing(t *testing.T) {
	h := newHarness(t)
	h.advisor.decideErr = errors.New("clef down")
	_, err := h.svc.Generate(context.Background(), recruiterID, "recruiter", postingID, applicationID)
	if code(err) != apperror.CodeAIServiceBusy {
		t.Fatalf("Generate() = %v, want AI_SERVICE_BUSY", err)
	}
	if h.budget.consumed != 1 || h.budget.released != 1 || h.repo.saves != 0 || h.advisor.explains != 0 {
		t.Fatalf("consumed=%d released=%d saves=%d explains=%d, want the unit given back and nothing stored",
			h.budget.consumed, h.budget.released, h.repo.saves, h.advisor.explains)
	}
}

func TestGenerateFallsBackToScoresWhenTheWriterFailsOrBreaksTheLimits(t *testing.T) {
	cases := map[string]func(*fakeAdvisor){
		"writer error":     func(a *fakeAdvisor) { a.explainErr = errors.New("no provider") },
		"summary too long": func(a *fakeAdvisor) { a.explanation.Summary = strings.Repeat("x", domain.MaxSummaryRunes+1) },
	}
	for name, mutate := range cases {
		t.Run(name, func(t *testing.T) {
			h := newHarness(t)
			mutate(h.advisor)
			got, err := h.svc.Generate(context.Background(), recruiterID, "recruiter", postingID, applicationID)
			if err != nil {
				t.Fatal(err)
			}
			if got.ExplanationSource != domain.ExplainedByScores || got.Verdict != domain.VerdictHire || !strings.Contains(got.Summary, "82") {
				t.Fatalf("advice = %+v, want the score explanation with the decision's verdict kept", got)
			}
			if h.budget.released != 0 || h.repo.saves != 1 {
				t.Fatalf("released=%d saves=%d, want the decision kept and stored", h.budget.released, h.repo.saves)
			}
		})
	}
}

func TestGenerateWithoutAnAdvisorIsNotEnabled(t *testing.T) {
	h := newHarness(t)
	svc, err := New(h.repo, h.reports, nil, h.budget)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Generate(context.Background(), recruiterID, "recruiter", postingID, applicationID); code(err) != apperror.CodeAIFeatureDisabled {
		t.Fatalf("Generate() = %v, want the not-enabled error", err)
	}
	state, err := svc.Get(context.Background(), recruiterID, "recruiter", postingID, applicationID)
	if err != nil || state.Available {
		t.Fatalf("Get() = %+v, %v, want available false", state, err)
	}
	// Someone else's Application is not found even while the feature is off.
	h.repo.targetErr = domain.ErrApplicationNotFound
	if _, err := svc.Generate(context.Background(), recruiterID, "recruiter", postingID, applicationID); code(err) != apperror.CodeApplicationNotFound {
		t.Fatalf("Generate() of a foreign application = %v, want APPLICATION_NOT_FOUND before the not-enabled error", err)
	}
}

func TestGetReportsAvailabilityAndTheStoredAdvice(t *testing.T) {
	h := newHarness(t)
	state, err := h.svc.Get(context.Background(), recruiterID, "recruiter", postingID, applicationID)
	if err != nil || !state.Available || state.Advice != nil {
		t.Fatalf("Get() = %+v, %v, want available with no advice yet", state, err)
	}
	h.repo.stored = &domain.Stored{Advice: domain.Advice{ApplicationID: applicationID, Summary: "earlier"}}
	state, err = h.svc.Get(context.Background(), recruiterID, "recruiter", postingID, applicationID)
	if err != nil || state.Advice == nil || state.Advice.Summary != "earlier" {
		t.Fatalf("Get() = %+v, %v, want the stored advice", state, err)
	}
	h.repo.targetErr = domain.ErrApplicationNotFound
	if _, err := h.svc.Get(context.Background(), recruiterID, "recruiter", postingID, applicationID); code(err) != apperror.CodeApplicationNotFound {
		t.Fatalf("Get() of a foreign application = %v, want APPLICATION_NOT_FOUND", err)
	}
	if _, err := h.svc.Get(context.Background(), recruiterID, "candidate", postingID, applicationID); code(err) != apperror.CodeForbidden {
		t.Fatalf("Get() as a candidate = %v, want FORBIDDEN", err)
	}
}

func TestEvidenceIsCappedAndCleaned(t *testing.T) {
	h := newHarness(t)
	long := strings.Repeat("a", 2000)
	h.reports.report.GradedQuestions[0].Criteria[0].Feedback = &long
	if _, err := h.svc.Generate(context.Background(), recruiterID, "recruiter", postingID, applicationID); err != nil {
		t.Fatal(err)
	}
	got := h.advisor.decideSeen.Questions[0].Criteria[0].Feedback
	if len([]rune(got)) > maxFeedbackRunes {
		t.Fatalf("feedback has %d runes, want at most %d", len([]rune(got)), maxFeedbackRunes)
	}
}

// SEC-02: advice summarizes the interview's answers and scores, so a Recruiter reading stored advice leaves
// an audit row, and no row means no advice.
func TestReadingStoredAdviceIsAudited(t *testing.T) {
	h := newHarness(t)
	h.repo.stored = &domain.Stored{Advice: domain.Advice{ApplicationID: applicationID, Summary: "earlier"}}

	if _, err := h.svc.Get(context.Background(), recruiterID, "recruiter", postingID, applicationID); err != nil {
		t.Fatal(err)
	}
	if _, err := h.svc.Generate(context.Background(), recruiterID, "recruiter", postingID, applicationID); err != nil {
		t.Fatal(err)
	}
	if h.repo.audits != 2 {
		t.Fatalf("audit rows = %d, want one for the Get and one for the repeated Generate", h.repo.audits)
	}

	h.repo.auditErr = errors.New("audit table unavailable")
	state, err := h.svc.Get(context.Background(), recruiterID, "recruiter", postingID, applicationID)
	if err == nil || state.Advice != nil {
		t.Fatalf("Get() = %+v, %v, want the audit failure and no advice", state, err)
	}
	if advice, err := h.svc.Generate(context.Background(), recruiterID, "recruiter", postingID, applicationID); err == nil || advice.Summary != "" {
		t.Fatalf("Generate() = %+v, %v, want the audit failure and no advice", advice, err)
	}
}

func TestAdviceThatDoesNotExistYetWritesNoAuditRow(t *testing.T) {
	h := newHarness(t)
	if _, err := h.svc.Get(context.Background(), recruiterID, "recruiter", postingID, applicationID); err != nil {
		t.Fatal(err)
	}
	if h.repo.audits != 0 {
		t.Fatalf("audit rows = %d, want none when nothing was read", h.repo.audits)
	}
}
