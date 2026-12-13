package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/extract"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmbudget"
	"github.com/google/uuid"
)

type searchRepo struct {
	Repository
	vector []domain.Hit
	text   []domain.Hit
}

func (r *searchRepo) SearchVector(context.Context, uuid.UUID, []float32, int) ([]domain.Hit, error) {
	return r.vector, nil
}
func (r *searchRepo) SearchText(context.Context, uuid.UUID, string, int) ([]domain.Hit, error) {
	return r.text, nil
}

type fakeModel struct {
	calls int
	in    domain.ModelInput
	reply domain.Reply
	err   error
	delay time.Duration
}

func (m *fakeModel) Answer(ctx context.Context, in domain.ModelInput) (domain.Reply, error) {
	m.calls++
	m.in = in
	if m.delay > 0 {
		select {
		case <-time.After(m.delay):
		case <-ctx.Done():
			return domain.Reply{}, ctx.Err()
		}
	}
	return m.reply, m.err
}

type fakeGuard struct {
	consumed []uuid.UUID
	exceeded bool
}

func (g *fakeGuard) Consume(_ context.Context, user uuid.UUID) error {
	if g.exceeded {
		return llmbudget.ErrExceeded()
	}
	g.consumed = append(g.consumed, user)
	return nil
}
func (g *fakeGuard) Release(context.Context, uuid.UUID) error { return nil }

type answerTest struct {
	s     *Service
	repo  *searchRepo
	emb   *fakeEmbedder
	model *fakeModel
	guard *fakeGuard
}

func newAnswerTest() *answerTest {
	repo := &searchRepo{}
	emb := &fakeEmbedder{}
	model := &fakeModel{}
	guard := &fakeGuard{}
	s := NewService(repo, &fakeStore{})
	s.SetIngestion(&fakeIngestRepo{}, &objectStore{}, extract.New(), emb)
	s.SetAnswering(model, guard, 0.30, time.Second)
	return &answerTest{s: s, repo: repo, emb: emb, model: model, guard: guard}
}

func (a *answerTest) withPassage(similarity float64) uuid.UUID {
	id := uuid.New()
	a.repo.vector = append(a.repo.vector, domain.Hit{PassageID: id, Content: "Staff may work from home two days a week.", Similarity: similarity})
	return id
}

func TestAnswerRecruitment_RedirectSkipsEverything(t *testing.T) {
	a := newAnswerTest()
	a.withPassage(0.9)
	got := a.s.AnswerRecruitment(context.Background(), uuid.New(), uuid.New(), "Did I pass?")
	if got.Text != domain.FixedRecruitment || got.Source != domain.SourceFixed || got.FixedReason != domain.FixedRedirect {
		t.Fatalf("%+v", got)
	}
	if a.emb.calls != 0 || a.model.calls != 0 || len(a.guard.consumed) != 0 {
		t.Fatalf("embed %d model %d charged %d", a.emb.calls, a.model.calls, len(a.guard.consumed))
	}
}

func TestAnswerRecruitment_LowRelevanceSkipsTheModel(t *testing.T) {
	a := newAnswerTest()
	if got := a.s.AnswerRecruitment(context.Background(), uuid.New(), uuid.New(), "What does the team build?"); got.FixedReason != domain.FixedLowRelevance {
		t.Fatalf("no passages: %+v", got)
	}
	a.withPassage(0.12)
	if got := a.s.AnswerRecruitment(context.Background(), uuid.New(), uuid.New(), "What does the team build?"); got.FixedReason != domain.FixedLowRelevance {
		t.Fatalf("weak passage: %+v", got)
	}
	if a.model.calls != 0 || len(a.guard.consumed) != 0 {
		t.Fatalf("model %d, charged %d", a.model.calls, len(a.guard.consumed))
	}
}

func TestAnswerRecruitment_Grounded(t *testing.T) {
	a := newAnswerTest()
	id := a.withPassage(0.8)
	a.model.reply = domain.Reply{Answerable: true, Answer: " Staff can work from home two days a week. ", Citations: []uuid.UUID{id}}
	payer := uuid.New()
	got := a.s.AnswerRecruitment(context.Background(), payer, uuid.New(), "Can I work remotely?")
	if got.Source != domain.SourceGrounded || got.Text != "Staff can work from home two days a week." || len(got.Citations) != 1 || got.Citations[0] != id {
		t.Fatalf("%+v", got)
	}
	if len(a.model.in.Passages) != 1 || a.model.in.Question != "Can I work remotely?" {
		t.Fatalf("model input %+v", a.model.in)
	}
	if len(a.guard.consumed) != 1 || a.guard.consumed[0] != payer {
		t.Fatalf("charged %v", a.guard.consumed)
	}
}

func TestAnswerRecruitment_RefusalsBecomeTheFixedLine(t *testing.T) {
	for name, tc := range map[string]struct {
		reply  func(id uuid.UUID) domain.Reply
		err    error
		delay  time.Duration
		reason string
	}{
		"not answerable": {reply: func(uuid.UUID) domain.Reply { return domain.Reply{Answerable: false} }, reason: domain.FixedNotAnswerable},
		"foreign citation": {reply: func(uuid.UUID) domain.Reply {
			return domain.Reply{Answerable: true, Answer: "Yes.", Citations: []uuid.UUID{uuid.New()}}
		}, reason: domain.FixedInvalidOutput},
		"commitment": {reply: func(id uuid.UUID) domain.Reply {
			return domain.Reply{Answerable: true, Answer: "You will get an offer.", Citations: []uuid.UUID{id}}
		}, reason: domain.FixedInvalidOutput},
		"model error": {reply: func(uuid.UUID) domain.Reply { return domain.Reply{} }, err: errors.New("503"), reason: domain.FixedProviderError},
		"timeout":     {reply: func(uuid.UUID) domain.Reply { return domain.Reply{} }, delay: 2 * time.Second, reason: domain.FixedProviderError},
	} {
		t.Run(name, func(t *testing.T) {
			a := newAnswerTest()
			id := a.withPassage(0.8)
			a.model.reply, a.model.err, a.model.delay = tc.reply(id), tc.err, tc.delay
			got := a.s.AnswerRecruitment(context.Background(), uuid.New(), uuid.New(), "Can I work remotely?")
			if got.Text != domain.FixedRecruitment || got.Source != domain.SourceFixed || got.FixedReason != tc.reason || len(got.Citations) != 0 {
				t.Fatalf("%+v", got)
			}
		})
	}
}

func TestAnswerRecruitment_BudgetSpent(t *testing.T) {
	a := newAnswerTest()
	a.withPassage(0.8)
	a.guard.exceeded = true
	got := a.s.AnswerRecruitment(context.Background(), uuid.New(), uuid.New(), "Can I work remotely?")
	if got.FixedReason != domain.FixedBudget || a.model.calls != 0 {
		t.Fatalf("%+v, model calls %d", got, a.model.calls)
	}
}

func TestAnswerRecruitment_NoEmbedderIsAProviderError(t *testing.T) {
	s := NewService(&searchRepo{}, &fakeStore{})
	s.SetAnswering(&fakeModel{}, &fakeGuard{}, 0.3, time.Second)
	if got := s.AnswerRecruitment(context.Background(), uuid.New(), uuid.New(), "Can I work remotely?"); got.FixedReason != domain.FixedProviderError {
		t.Fatalf("%+v", got)
	}
}

func TestAnswerPractice(t *testing.T) {
	a := newAnswerTest()
	a.model.reply = domain.Reply{Answerable: true, Answer: "Teams like this usually review every pull request."}
	got := a.s.AnswerPractice(context.Background(), uuid.New(), "Backend Engineer", "How do you do code review?")
	if got.Source != domain.SourceGeneral || got.Text != a.model.reply.Answer || len(a.model.in.Passages) != 0 || a.model.in.RoleTitle != "Backend Engineer" {
		t.Fatalf("%+v, in %+v", got, a.model.in)
	}
	if a.emb.calls != 0 {
		t.Fatal("practice embedded the question")
	}
	if got := a.s.AnswerPractice(context.Background(), uuid.New(), "Backend Engineer", "What's the salary?"); got.Text != domain.FixedPractice || got.FixedReason != domain.FixedRedirect {
		t.Fatalf("redirect: %+v", got)
	}
	a.model.reply = domain.Reply{Answerable: true, Answer: "You can start on Monday."}
	if got := a.s.AnswerPractice(context.Background(), uuid.New(), "Backend Engineer", "How is onboarding?"); got.Text != domain.FixedPractice || got.FixedReason != domain.FixedInvalidOutput {
		t.Fatalf("commitment: %+v", got)
	}
}
