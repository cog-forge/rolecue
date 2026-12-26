package service

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type fakeComparer struct {
	calls         int
	before, after domain.QuestionInputs
	language      string
	deadline      bool
	impact        domain.QuestionImpact
	err           error
}

func (f *fakeComparer) CompareQuestions(ctx context.Context, before, after domain.QuestionInputs, _ []domain.PostingQuestion, language string) (domain.QuestionImpact, error) {
	f.calls++
	f.before, f.after, f.language = before, after, language
	_, f.deadline = ctx.Deadline()
	return f.impact, f.err
}

// withQuestions is a rejected posting that equals validDraft and has one question.
func withQuestions(t *testing.T, comparer QuestionComparer) (*Service, *fakeRepository) {
	t.Helper()
	text := validText()
	repo := &fakeRepository{questions: []domain.PostingQuestion{{ID: uuid.New(), Content: "What is a goroutine?"}}}
	repo.record = domain.Record{StoredText: &text, JobPosting: domain.JobPosting{
		ID: uuid.New(), Title: "Backend Engineer", Status: domain.StatusRejected, SeniorityLevel: domain.Mid, Requirements: requirementRows("Go"),
	}}
	service, err := New(repo, newStore(), &fakeParser{})
	if err != nil {
		t.Fatal(err)
	}
	service.SetQuestionComparer(comparer)
	return service, repo
}

func impactOf(service *Service, change func(*domain.Draft)) (domain.QuestionImpact, error) {
	draft := validDraft()
	change(&draft)
	return service.QuestionImpact(context.Background(), uuid.New(), "recruiter", uuid.New(), draft, "vi")
}

func TestQuestionImpactComparesTheSavedPostingWithTheEdit(t *testing.T) {
	outdated := uuid.New()
	comparer := &fakeComparer{impact: domain.QuestionImpact{OutdatedQuestionIDs: []uuid.UUID{outdated}}}
	service, _ := withQuestions(t, comparer)
	got, err := impactOf(service, func(d *domain.Draft) { d.Requirements = requirementRows("Java"); d.RefinementNote = "Ask about APIs" })
	if err != nil || got.Changes == nil || len(got.OutdatedQuestionIDs) != 1 || got.OutdatedQuestionIDs[0] != outdated {
		t.Fatalf("impact = %#v, err = %v", got, err)
	}
	if comparer.before.Requirements[0].Name != "Go" || comparer.after.Requirements[0].Name != "Java" || comparer.after.RefinementNote != "Ask about APIs" ||
		comparer.before.RawText != validText() || comparer.language != "vi" || !comparer.deadline {
		t.Fatalf("the comparer got %+v", comparer)
	}
}

func TestQuestionImpactNeedsNoAIWhenNothingChanged(t *testing.T) {
	comparer := &fakeComparer{}
	service, repo := withQuestions(t, comparer)
	for name, change := range map[string]func(*domain.Draft){
		"nothing": func(*domain.Draft) {},
		"spacing": func(d *domain.Draft) { d.RawText = " " + d.RawText + "\n\n" },
		"salary":  func(d *domain.Draft) { d.SalaryMin = ptr(int32(1)); d.Location = ptr("Hà Nội") },
	} {
		got, err := impactOf(service, change)
		if err != nil || got.Changes == nil || got.OutdatedQuestionIDs == nil || len(got.Changes)+len(got.OutdatedQuestionIDs) != 0 {
			t.Errorf("%s: impact = %#v, err = %v", name, got, err)
		}
	}
	repo.questions = nil
	if _, err := impactOf(service, func(d *domain.Draft) { d.SeniorityLevel = domain.Senior }); err != nil {
		t.Errorf("a posting without questions: %v", err)
	}
	if comparer.calls != 0 {
		t.Errorf("the AI was asked %d times", comparer.calls)
	}
}

func TestQuestionImpactWithoutAnAnswer(t *testing.T) {
	change := func(d *domain.Draft) { d.SeniorityLevel = domain.Senior }
	service, _ := withQuestions(t, nil)
	_, err := impactOf(service, change)
	assertCode(t, err, apperror.CodeDraftCheckUnavailable)
	service, repo := withQuestions(t, &fakeComparer{err: errors.New("provider secret")})
	_, err = impactOf(service, change)
	assertCode(t, err, apperror.CodeDraftCheckUnavailable)
	repo.err = apperror.New(apperror.CodeJobPostingNotFound, "not found")
	_, err = impactOf(service, change)
	assertCode(t, err, apperror.CodeJobPostingNotFound)
	if _, err = service.QuestionImpact(context.Background(), uuid.New(), "candidate", uuid.New(), validDraft(), "en"); err == nil {
		t.Error("a candidate was answered")
	}
}

func TestRemovedQuestionsNeedKeepQuestions(t *testing.T) {
	service, repo := withQuestions(t, nil)
	edit := domain.Edit{RemoveQuestionIDs: []uuid.UUID{uuid.New()}}
	_, err := service.Update(context.Background(), uuid.New(), "recruiter", uuid.New(), edit)
	assertCode(t, err, apperror.CodeValidation)
	edit.KeepQuestions = true
	if _, err = service.Update(context.Background(), uuid.New(), "recruiter", uuid.New(), edit); err != nil || !repo.patch.KeepQuestions || len(repo.patch.RemoveQuestionIDs) != 1 {
		t.Fatalf("patch = %+v, err = %v", repo.patch, err)
	}
}
