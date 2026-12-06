//go:build integration

// The AI hiring advice store: the Recruiter reaches an Application only through their own posting, the advice
// is written once, and it goes with the Application. A migrated, disposable PostgreSQL database is needed,
// like the other tests in this package.

package tests

import (
	"context"
	"testing"
	"time"

	ed "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/features/hiringadvice/domain"
	hiringrepo "github.com/cog-forge/rolecue/api/internal/features/hiringadvice/repository"
	hiringservice "github.com/cog-forge/rolecue/api/internal/features/hiringadvice/service"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// hiringReports and hiringAdvisor stand in for the evaluation report and the two models; everything else in
// the advice flow (ownership, status, storage) is the real thing on a real database.
type hiringReports struct{ calls int }

func (r *hiringReports) Report(context.Context, uuid.UUID, string, uuid.UUID) (ed.Report, error) {
	r.calls++
	score := 77.0
	return ed.Report{Status: "completed", OverallScore: &score, QuestionCount: 1}, nil
}

type hiringAdvisor struct{ decides int }

func (a *hiringAdvisor) Decide(context.Context, domain.Evidence) (domain.Decision, error) {
	a.decides++
	return domain.Decision{Verdict: domain.VerdictHire, Confidence: 0.64, Model: "clef"}, nil
}

func (a *hiringAdvisor) Explain(context.Context, domain.Evidence, domain.Decision) (domain.Explanation, error) {
	return domain.Explanation{Summary: "Solid overall.", Strengths: []string{"Good design."}}, nil
}

func TestHiringAdviceTargetIsFoundOnlyThroughTheOwnPosting(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	repo := hiringrepo.NewRepository(pool)
	owner, stranger := s.user("recruiter"), s.user("recruiter")
	postingID := s.posting(owner, "intake_closed", slot(1))
	otherPosting := s.posting(owner, "open", slot(1))
	appID := s.application(postingID, s.user("candidate"))
	setStatusAndDeadline(s, appID, "interviewed", lcTime(lcAt(time.Hour)))

	target, err := repo.Target(ctx, owner, postingID, appID)
	if err != nil {
		t.Fatal(err)
	}
	if target.ApplicationStatus != "interviewed" || target.PostingTitle != "app posting" || target.InterviewID != nil {
		t.Fatalf("Target() = %+v, want the interviewed application without a session", target)
	}
	interviewID := s.interview(appID)
	target, err = repo.Target(ctx, owner, postingID, appID)
	if err != nil || target.InterviewID == nil || *target.InterviewID != interviewID {
		t.Fatalf("Target() = %+v, %v, want the session %s", target, err, interviewID)
	}
	if _, err := repo.Target(ctx, stranger, postingID, appID); err != domain.ErrApplicationNotFound {
		t.Fatalf("Target() for another Recruiter = %v, want APPLICATION_NOT_FOUND", err)
	}
	if _, err := repo.Target(ctx, owner, otherPosting, appID); err != domain.ErrApplicationNotFound {
		t.Fatalf("Target() on another posting = %v, want APPLICATION_NOT_FOUND", err)
	}
}

func TestHiringAdviceIsWrittenOnceAndReadBack(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	repo := hiringrepo.NewRepository(pool)
	owner := s.user("recruiter")
	postingID := s.posting(owner, "intake_closed", slot(1))
	appID := s.application(postingID, s.user("candidate"))

	if got, err := repo.Get(ctx, appID); err != nil || got != nil {
		t.Fatalf("Get() before any advice = %+v, %v, want nil", got, err)
	}
	first := domain.Stored{Model: "clef-flash", Advice: domain.Advice{
		ApplicationID: appID, Verdict: domain.VerdictHire, Confidence: 0.73, Summary: "Strong design answers.",
		Strengths: []string{"Clear trade-offs."}, ExplanationSource: domain.ExplainedByModel,
		Source: domain.SourceAI, GeneratedAt: lcAt(0),
	}}
	saved, err := repo.Save(ctx, first)
	if err != nil {
		t.Fatal(err)
	}
	if saved.Advice.Verdict != domain.VerdictHire || saved.Advice.Confidence != 0.73 || len(saved.Advice.Strengths) != 1 ||
		saved.Advice.Concerns == nil || len(saved.Advice.Concerns) != 0 || saved.Model != "clef-flash" || saved.Advice.Source != domain.SourceAI {
		t.Fatalf("Save() = %+v, want the advice back with an empty (not null) concerns list", saved)
	}

	second := first
	second.Advice.Verdict = domain.VerdictNoHire
	second.Advice.Summary = "Later attempt."
	kept, err := repo.Save(ctx, second)
	if err != nil {
		t.Fatal(err)
	}
	if kept.Advice.Verdict != domain.VerdictHire || kept.Advice.Summary != "Strong design answers." {
		t.Fatalf("second Save() = %+v, want the first advice kept", kept)
	}
}

func TestHiringAdviceGoesWithTheApplication(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	repo := hiringrepo.NewRepository(pool)
	owner := s.user("recruiter")
	postingID := s.posting(owner, "intake_closed", slot(1))
	appID := s.application(postingID, s.user("candidate"))
	if _, err := repo.Save(ctx, domain.Stored{Model: "clef", Advice: domain.Advice{
		ApplicationID: appID, Verdict: domain.VerdictNoHire, Confidence: 0.2, Summary: "x",
		ExplanationSource: domain.ExplainedByScores, Source: domain.SourceAI, GeneratedAt: lcAt(0),
	}}); err != nil {
		t.Fatal(err)
	}
	s.exec(`DELETE FROM public.applications WHERE id = $1`, appID)
	if got, err := repo.Get(ctx, appID); err != nil || got != nil {
		t.Fatalf("Get() after the application was deleted = %+v, %v, want nil", got, err)
	}
}

func TestHiringAdviceFlowOnARealDatabase(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	owner, stranger := s.user("recruiter"), s.user("recruiter")
	postingID := s.posting(owner, "intake_closed", slot(1))
	appID := s.application(postingID, s.user("candidate"))
	setStatusAndDeadline(s, appID, "interviewed", lcTime(lcAt(time.Hour)))
	s.interview(appID)
	reports, advisor := &hiringReports{}, &hiringAdvisor{}
	svc, err := hiringservice.New(hiringrepo.NewRepository(pool), reports, advisor, nil)
	if err != nil {
		t.Fatal(err)
	}

	state, err := svc.Get(ctx, owner, "recruiter", postingID, appID)
	if err != nil || !state.Available || state.Advice != nil {
		t.Fatalf("Get() before asking = %+v, %v, want available and no advice", state, err)
	}
	if _, err := svc.Generate(ctx, stranger, "recruiter", postingID, appID); codeOf(err) != apperror.CodeApplicationNotFound {
		t.Fatalf("Generate() for another Recruiter's posting = %v, want APPLICATION_NOT_FOUND", err)
	}
	if advisor.decides != 0 {
		t.Fatal("a stranger reached the decision model")
	}

	first, err := svc.Generate(ctx, owner, "recruiter", postingID, appID)
	if err != nil || first.Verdict != domain.VerdictHire || first.Confidence != 0.64 || first.ExplanationSource != domain.ExplainedByModel {
		t.Fatalf("Generate() = %+v, %v, want a model-explained hire at 0.64", first, err)
	}
	again, err := svc.Generate(ctx, owner, "recruiter", postingID, appID)
	if err != nil || advisor.decides != 1 || !again.GeneratedAt.Equal(first.GeneratedAt) {
		t.Fatalf("second Generate() = %+v, %v, decides %d, want the stored advice and no new call", again, err, advisor.decides)
	}

	// The advice stays readable after the final decision, and a decided Application takes no new advice.
	setStatusAndDeadline(s, appID, "approved", lcTime(lcAt(time.Hour)))
	state, err = svc.Get(ctx, owner, "recruiter", postingID, appID)
	if err != nil || state.Advice == nil || state.Advice.Verdict != domain.VerdictHire {
		t.Fatalf("Get() after the decision = %+v, %v, want the stored advice", state, err)
	}
	other := s.application(postingID, s.user("candidate"))
	setStatusAndDeadline(s, other, "rejected", lcTime(lcAt(time.Hour)))
	if _, err := svc.Generate(ctx, owner, "recruiter", postingID, other); codeOf(err) != apperror.CodeApplicationNotInterviewed {
		t.Fatalf("Generate() on a decided application = %v, want APPLICATION_NOT_INTERVIEWED", err)
	}
}
