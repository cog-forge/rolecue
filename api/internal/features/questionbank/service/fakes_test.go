package service

import (
	"context"
	"errors"
	"fmt"
	"testing"

	evaluationdomain "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type fakeRepository struct {
	posting     domain.Posting
	postingErr  error
	existing    []domain.CoreQuestion
	input       domain.GenerationInput
	ownsErr     error
	saveErr     error
	opErr       error
	saved       []string
	savedGraded []domain.GeneratedQuestion
	catalog     []domain.RubricOption
	catalogErr  error
	catalogCall int
	catalogFor  uuid.UUID
	savedFor    string
	listCalls   int
	inputCalls  int
	saveCalls   int
	opCalls     int
	gotRecruit  uuid.UUID
	gotContent  string
	gotQuestion uuid.UUID
	// active are the metrics a generated bank must cover (nil: nothing to assess); coverage and coverageErr
	// are what Coverage returns after a write or on a read.
	active        []uuid.UUID
	activeFor     *uuid.UUID
	activeCalls   int
	coverage      evaluationdomain.CoverageReport
	coverageErr   error
	coverageCalls int
	gaps          []domain.DifficultyGap
	existingCov   []evaluationdomain.CoverageQuestion
	importResult  domain.ImportFromBankResult
	importErr     error
	importIDs     []uuid.UUID
}

func (f *fakeRepository) Coverage(context.Context, uuid.UUID) (evaluationdomain.CoverageReport, error) {
	f.coverageCalls++
	return f.coverage, f.coverageErr
}

func (f *fakeRepository) DifficultyGaps(context.Context, uuid.UUID, uuid.UUID) ([]domain.DifficultyGap, error) {
	return f.gaps, nil
}

func (f *fakeRepository) ActiveMetrics(_ context.Context, postingID *uuid.UUID) ([]uuid.UUID, error) {
	f.activeCalls++
	f.activeFor = postingID
	return f.active, nil
}

func (f *fakeRepository) Posting(_ context.Context, recruiterID, _ uuid.UUID) (domain.Posting, error) {
	f.gotRecruit = recruiterID
	return f.posting, f.postingErr
}

func (f *fakeRepository) CandidateOwnsJD(context.Context, uuid.UUID, uuid.UUID) error {
	return f.ownsErr
}

func (f *fakeRepository) List(context.Context, uuid.UUID) ([]domain.CoreQuestion, error) {
	f.listCalls++
	return f.existing, nil
}

func (f *fakeRepository) ListBank(context.Context, uuid.UUID, uuid.UUID) ([]domain.BankQuestion, error) {
	f.listCalls++
	out := make([]domain.BankQuestion, 0, len(f.existing))
	for _, q := range f.existing {
		out = append(out, domain.NewBankQuestion(q.ID, q.Content, domain.DifficultyMedium, nil, domain.RubricState{}, nil))
	}
	return out, nil
}

func (f *fakeRepository) RubricCatalog(_ context.Context, recruiterID uuid.UUID) ([]domain.RubricOption, error) {
	f.catalogCall++
	f.catalogFor = recruiterID
	return f.catalog, f.catalogErr
}

func (f *fakeRepository) GenerationInput(context.Context, uuid.UUID) (domain.GenerationInput, error) {
	f.inputCalls++
	return f.input, nil
}

func (f *fakeRepository) Add(_ context.Context, recruiterID, _ uuid.UUID, content string) (domain.BankQuestion, error) {
	f.opCalls++
	f.gotRecruit, f.gotContent = recruiterID, content
	return domain.NewBankQuestion(uuid.New(), content, domain.DifficultyMedium, nil, domain.RubricState{}, nil), f.opErr
}

func (f *fakeRepository) Update(_ context.Context, recruiterID, _, questionID uuid.UUID, content string) (domain.BankQuestion, error) {
	f.opCalls++
	f.gotRecruit, f.gotQuestion, f.gotContent = recruiterID, questionID, content
	return domain.NewBankQuestion(questionID, content, domain.DifficultyMedium, nil, domain.RubricState{}, nil), f.opErr
}

func (f *fakeRepository) Delete(_ context.Context, recruiterID, _, questionID uuid.UUID) error {
	f.opCalls++
	f.gotRecruit, f.gotQuestion = recruiterID, questionID
	return f.opErr
}

func (f *fakeRepository) SaveForPosting(_ context.Context, recruiterID, _ uuid.UUID, questions []domain.GeneratedQuestion) ([]domain.BankQuestion, error) {
	f.saveCalls++
	contents := make([]string, 0, len(questions))
	out := make([]domain.BankQuestion, 0, len(questions))
	for _, q := range questions {
		contents = append(contents, q.Content)
		out = append(out, domain.NewBankQuestion(uuid.New(), q.Content, q.Difficulty, q.RubricID, domain.RubricState{Active: true, Permitted: true}, q.ExpectedAnswer))
	}
	f.gotRecruit, f.saved, f.savedGraded, f.savedFor = recruiterID, contents, questions, "posting"
	return out, f.saveErr
}

func (f *fakeRepository) AppendForPosting(_ context.Context, recruiterID, _ uuid.UUID, questions []domain.GeneratedQuestion, _ float64, _ map[uuid.UUID]struct{}, _ map[uuid.UUID][]uuid.UUID) ([]domain.BankQuestion, error) {
	f.saveCalls++
	contents := make([]string, 0, len(questions))
	out := make([]domain.BankQuestion, 0, len(questions))
	for _, q := range questions {
		contents = append(contents, q.Content)
		out = append(out, domain.NewBankQuestion(uuid.New(), q.Content, q.Difficulty, q.RubricID, domain.RubricState{Active: true, Permitted: true}, q.ExpectedAnswer))
	}
	f.gotRecruit, f.saved, f.savedGraded, f.savedFor = recruiterID, contents, questions, "posting"
	return out, f.saveErr
}

func (f *fakeRepository) ImportFromBank(_ context.Context, recruiterID, _ uuid.UUID, questionIDs []uuid.UUID) (domain.ImportFromBankResult, error) {
	f.opCalls++
	f.gotRecruit = recruiterID
	f.importIDs = questionIDs
	return f.importResult, f.importErr
}

func (f *fakeRepository) ExistingCoverageBank(context.Context, uuid.UUID) ([]evaluationdomain.CoverageQuestion, error) {
	return f.existingCov, nil
}

func (f *fakeRepository) SaveForPractice(_ context.Context, _, _ uuid.UUID, questions []domain.GeneratedQuestion) ([]domain.CoreQuestion, error) {
	f.saveCalls++
	contents := make([]string, 0, len(questions))
	for _, q := range questions {
		contents = append(contents, q.Content)
	}
	f.saved, f.savedGraded, f.savedFor = contents, questions, "practice"
	return toQuestions(contents), f.saveErr
}

func toQuestions(contents []string) []domain.CoreQuestion {
	out := make([]domain.CoreQuestion, 0, len(contents))
	for _, c := range contents {
		out = append(out, domain.CoreQuestion{ID: uuid.New(), Content: c})
	}
	return out
}

type fakeGenerator struct {
	calls  int
	gotIn  domain.GenerationInput
	gotNum int
	fn     func(call int) (domain.GenerationCandidate, error)
}

func (g *fakeGenerator) Generate(_ context.Context, in domain.GenerationInput, count int) (domain.GenerationCandidate, error) {
	g.calls++
	g.gotIn, g.gotNum = in, count
	return g.fn(g.calls)
}

// subject is a distinct made-up term per question, so templated fixture questions are not near duplicates of
// each other (KAN-384) the way questions that differ only in a number would be.
func subject(topic, question int) string {
	k := topic*97 + question
	return fmt.Sprintf("term%c%c", 'a'+rune(k/26%26), 'a'+rune(k%26))
}

func questionsOf(n int) domain.GenerationCandidate {
	c := domain.GenerationCandidate{Questions: []domain.GeneratedQuestion{}}
	for i := 0; i < n; i++ {
		c.Questions = append(c.Questions, domain.GeneratedQuestion{Content: fmt.Sprintf("Question number %d?", i+1)})
	}
	return c
}

func assertCode(t *testing.T, err error, code apperror.Code) {
	t.Helper()
	var got *apperror.AppError
	if !errors.As(err, &got) || got == nil || got.Code != code {
		t.Fatalf("error = %v, want code %s", err, code)
	}
}

func readyRepo() *fakeRepository {
	return &fakeRepository{
		posting: domain.Posting{JDID: uuid.New(), Status: domain.PostingPending},
		input: domain.GenerationInput{
			Seniority:      domain.SeniorityLevel{Name: "Senior"},
			Requirements:   []domain.ConfirmedRequirement{{Name: "Go", Target: "backend", Type: "required"}},
			RefinementNote: "skip Docker",
		},
	}
}

func newService(t *testing.T, repo Repository, gen Generator, retries, size int) *Service {
	t.Helper()
	s, err := New(repo, gen, retries, size)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func (f *fakeRepository) WriteQuestion(_ context.Context, _, _ uuid.UUID, _ *uuid.UUID, _ domain.QuestionPatch) (domain.BankQuestion, error) {
	f.opCalls++
	return domain.BankQuestion{}, f.opErr
}
func (f *fakeRepository) ApplyRubric(_ context.Context, _, _ uuid.UUID, _ domain.BulkRubricRequest) ([]domain.BankQuestion, error) {
	f.opCalls++
	return nil, f.opErr
}
