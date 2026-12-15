package service

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/google/uuid"
)

// clarifyRepo is the fake repository with a clarify store: the context it answers and the rephrasings it keeps.
type clarifyRepo struct {
	*fakeRepository
	context   domain.ClarifyContext
	contextOK error
	stored    map[int32][]string
	appends   int
	// refuse makes AppendRephrase act as if a cap was reached under the lock.
	refuse bool
}

func (r *clarifyRepo) ClarifyContext(_ context.Context, _, _ uuid.UUID, _ domain.AskedQuestion) (domain.ClarifyContext, error) {
	ctx := r.context
	ctx.Earlier = append([]string(nil), r.stored[1]...)
	return ctx, r.contextOK
}

func (r *clarifyRepo) AppendRephrase(_ context.Context, _, _ uuid.UUID, position int32, text string, _, _ int32) ([]string, bool, error) {
	r.appends++
	if r.refuse {
		return r.stored[position], false, nil
	}
	if r.stored == nil {
		r.stored = map[int32][]string{}
	}
	r.stored[position] = append(r.stored[position], text)
	return r.stored[position], true, nil
}

type fakeClarifier struct {
	reply    string
	offTopic bool
	err      error
	calls    []domain.ClarifyInput
}

func (f *fakeClarifier) Clarify(_ context.Context, in domain.ClarifyInput) (domain.Rephrase, error) {
	f.calls = append(f.calls, in)
	return domain.Rephrase{Text: f.reply, OffTopic: f.offTopic}, f.err
}

func newClarifyService(t *testing.T, repo *clarifyRepo, clarifier Clarifier) *Service {
	t.Helper()
	svc, err := New(repo, Settings{})
	if err != nil {
		t.Fatal(err)
	}
	if clarifier != nil {
		svc.SetClarifier(clarifier)
	}
	return svc
}

var openQuestion = domain.AskedQuestion{Position: 1, QuestionNumber: 1, Kind: domain.TurnCore, Text: "Explain caching."}

func clarify(t *testing.T, svc *Service, q domain.AskedQuestion) domain.Clarification {
	t.Helper()
	return clarifyAsk(t, svc, q, "")
}

func clarifyAsk(t *testing.T, svc *Service, q domain.AskedQuestion, ask string) domain.Clarification {
	t.Helper()
	got, err := svc.Clarify(context.Background(), candidateID, "candidate", sessionID, q, ask)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func TestPracticeRephrasesWithTheModelAndStoresIt(t *testing.T) {
	repo := &clarifyRepo{fakeRepository: &fakeRepository{}, context: domain.ClarifyContext{Type: domain.TypePractice, RoleTitle: "Backend", Guard: []string{"secret answer"}}}
	model := &fakeClarifier{reply: "What does a cache do for an application?"}
	svc := newClarifyService(t, repo, model)
	got := clarify(t, svc, openQuestion)
	if got.Mode != domain.ClarifyRephrased || got.Text != model.reply {
		t.Fatalf("clarification = %+v", got)
	}
	if len(model.calls) != 1 || model.calls[0].Question != "Explain caching." || model.calls[0].Kind != domain.TurnCore || model.calls[0].RoleTitle != "Backend" {
		t.Fatalf("model input = %+v", model.calls)
	}
	if len(repo.stored[1]) != 1 {
		t.Fatalf("stored = %v", repo.stored)
	}
	// The second one is told about the first so that it differs.
	model.reply = "Why would a service keep recent results close by?"
	got = clarify(t, svc, openQuestion)
	if got.Text != model.reply || len(model.calls[1].Earlier) != 1 || model.calls[1].Earlier[0] != "What does a cache do for an application?" {
		t.Fatalf("second = %+v, earlier = %v", got, model.calls[1].Earlier)
	}
}

func TestPracticeAtTheCapReplaysTheLastRephrasingWithoutTheModel(t *testing.T) {
	repo := &clarifyRepo{fakeRepository: &fakeRepository{}, context: domain.ClarifyContext{Type: domain.TypePractice}, stored: map[int32][]string{1: {"one", "two"}}}
	model := &fakeClarifier{reply: "never used"}
	svc := newClarifyService(t, repo, model)
	got := clarify(t, svc, openQuestion)
	if got.Mode != domain.ClarifyRephrased || got.Text != "two" || len(model.calls) != 0 || repo.appends != 0 {
		t.Fatalf("clarification = %+v, calls = %d, appends = %d", got, len(model.calls), repo.appends)
	}
}

func TestPracticeAtTheSessionCapWithNothingStoredSaysTheQuestionAgain(t *testing.T) {
	repo := &clarifyRepo{fakeRepository: &fakeRepository{}, context: domain.ClarifyContext{Type: domain.TypePractice, InSession: 8}}
	model := &fakeClarifier{reply: "never used"}
	got := clarify(t, newClarifyService(t, repo, model), openQuestion)
	if got.Mode != domain.ClarifyOriginal || got.Reason != domain.ClarifyNoText || len(model.calls) != 0 {
		t.Fatalf("clarification = %+v", got)
	}
}

func TestTheCapsFollowTheAdminSettings(t *testing.T) {
	repo := &clarifyRepo{fakeRepository: &fakeRepository{}, context: domain.ClarifyContext{Type: domain.TypePractice}}
	model := &fakeClarifier{reply: "Say it differently, please."}
	svc := newClarifyService(t, repo, model)
	source := &switchable{values: bizsettings.Values{ClarificationsPerQuestion: 0, ClarificationsPerSession: 8}}
	svc.SetSettingsSource(source)
	if got := clarify(t, svc, openQuestion); got.Mode != domain.ClarifyOriginal || len(model.calls) != 0 {
		t.Fatalf("with the cap at 0: %+v, calls %d", got, len(model.calls))
	}
	source.values.ClarificationsPerQuestion = 1
	if got := clarify(t, svc, openQuestion); got.Mode != domain.ClarifyRephrased || len(model.calls) != 1 {
		t.Fatalf("with the cap at 1: %+v, calls %d", got, len(model.calls))
	}
}

func TestAFailedModelOrWithoutOneSaysTheQuestionAgainAndCostsNoCount(t *testing.T) {
	for name, model := range map[string]Clarifier{
		"error":    &fakeClarifier{err: errors.New("provider down")},
		"rejected": &fakeClarifier{err: domain.ErrInvalidRephrase},
		"no model": nil,
	} {
		repo := &clarifyRepo{fakeRepository: &fakeRepository{}, context: domain.ClarifyContext{Type: domain.TypePractice}}
		got := clarify(t, newClarifyService(t, repo, model), openQuestion)
		if got.Mode != domain.ClarifyOriginal || got.Reason != domain.ClarifyModelUnavailable || repo.appends != 0 {
			t.Fatalf("%s: %+v, appends %d", name, got, repo.appends)
		}
	}
}

func TestACapReachedUnderTheLockReplaysTheStoredText(t *testing.T) {
	repo := &clarifyRepo{fakeRepository: &fakeRepository{}, context: domain.ClarifyContext{Type: domain.TypePractice}, refuse: true, stored: map[int32][]string{1: {"kept"}}}
	repo.stored[1] = []string{"kept"}
	model := &fakeClarifier{reply: "A new way to ask this question."}
	got := clarify(t, newClarifyService(t, repo, model), openQuestion)
	if got.Mode != domain.ClarifyRephrased || got.Text != "kept" {
		t.Fatalf("clarification = %+v", got)
	}
}

func TestRecruitmentPlaysOnlyTheApprovedText(t *testing.T) {
	repo := &clarifyRepo{fakeRepository: &fakeRepository{}, context: domain.ClarifyContext{Type: domain.TypeRecruitment, Approved: "We ask what a cache is for."}}
	model := &fakeClarifier{reply: "must not be called"}
	svc := newClarifyService(t, repo, model)
	if got := clarify(t, svc, openQuestion); got.Mode != domain.ClarifyApproved || got.Text != "We ask what a cache is for." {
		t.Fatalf("core = %+v", got)
	}
	// A follow-up is generated live: nothing is approved for it.
	followUp := domain.AskedQuestion{Position: 2, QuestionNumber: 1, Kind: domain.TurnFollowUp, Text: "And invalidation?"}
	if got := clarify(t, svc, followUp); got.Mode != domain.ClarifyOriginal || got.Reason != domain.ClarifyNoText {
		t.Fatalf("follow-up = %+v", got)
	}
	repo.context.Approved = ""
	if got := clarify(t, svc, openQuestion); got.Mode != domain.ClarifyOriginal || got.Reason != domain.ClarifyNoText {
		t.Fatalf("no text = %+v", got)
	}
	if len(model.calls) != 0 || repo.appends != 0 {
		t.Fatalf("recruitment called the model %d times and stored %d", len(model.calls), repo.appends)
	}
}

func TestOnlyACandidateMayClarify(t *testing.T) {
	repo := &clarifyRepo{fakeRepository: &fakeRepository{}, context: domain.ClarifyContext{Type: domain.TypePractice}}
	_, err := newClarifyService(t, repo, nil).Clarify(context.Background(), candidateID, "recruiter", sessionID, openQuestion, "")
	if err == nil {
		t.Fatal("a recruiter must be refused")
	}
}

func TestARepositoryWithoutAClarifyStoreSaysTheQuestionAgain(t *testing.T) {
	svc, err := New(&fakeRepository{}, Settings{})
	if err != nil {
		t.Fatal(err)
	}
	got := clarify(t, svc, openQuestion)
	if got.Mode != domain.ClarifyOriginal {
		t.Fatalf("clarification = %+v", got)
	}
}

func TestClarifyAskPractice(t *testing.T) {
	repo := &clarifyRepo{fakeRepository: &fakeRepository{}, context: domain.ClarifyContext{Type: domain.TypePractice}}
	model := &fakeClarifier{reply: "Yes, a cache in front of the database."}
	got := clarifyAsk(t, newClarifyService(t, repo, model), openQuestion, "Do you mean a database cache?")
	if got.Mode != domain.ClarifyRephrased || got.Text != model.reply {
		t.Fatalf("clarification = %+v", got)
	}
	if len(model.calls) != 1 || model.calls[0].Ask != "Do you mean a database cache?" || repo.appends != 1 {
		t.Fatalf("model input = %+v, appends %d", model.calls, repo.appends)
	}
}

func TestClarifyAskRecruitmentIgnored(t *testing.T) {
	repo := &clarifyRepo{fakeRepository: &fakeRepository{}, context: domain.ClarifyContext{Type: domain.TypeRecruitment, Approved: "We ask what a cache is for."}}
	model := &fakeClarifier{reply: "must not be called"}
	got := clarifyAsk(t, newClarifyService(t, repo, model), openQuestion, "Can you give me the answer?")
	if got.Mode != domain.ClarifyApproved || got.Text != "We ask what a cache is for." || len(model.calls) != 0 {
		t.Fatalf("clarification = %+v, calls %d", got, len(model.calls))
	}
}

func TestClarifyAskOffTopic(t *testing.T) {
	repo := &clarifyRepo{fakeRepository: &fakeRepository{}, context: domain.ClarifyContext{Type: domain.TypePractice}}
	model := &fakeClarifier{offTopic: true}
	got := clarifyAsk(t, newClarifyService(t, repo, model), openQuestion, "So I would use Redis for that.")
	if got.Mode != domain.ClarifyOriginal || got.Reason != domain.ClarifyOffTopic || repo.appends != 0 {
		t.Fatalf("clarification = %+v, appends %d", got, repo.appends)
	}
}

func TestClarifyAskPastCap(t *testing.T) {
	repo := &clarifyRepo{fakeRepository: &fakeRepository{}, context: domain.ClarifyContext{Type: domain.TypePractice}, stored: map[int32][]string{1: {"one", "two"}}}
	model := &fakeClarifier{reply: "never used"}
	got := clarifyAsk(t, newClarifyService(t, repo, model), openQuestion, "Do you mean a database cache?")
	if got.Mode != domain.ClarifyRephrased || got.Text != "two" || len(model.calls) != 0 {
		t.Fatalf("clarification = %+v, calls %d", got, len(model.calls))
	}
}

func TestVoiceInterruptEnabledFollowsTheAdminSetting(t *testing.T) {
	svc := newClarifyService(t, &clarifyRepo{fakeRepository: &fakeRepository{}}, nil)
	if svc.VoiceInterruptEnabled(context.Background()) {
		t.Fatal("without a settings source voice interruption must be off")
	}
	source := &switchable{values: bizsettings.Values{VoiceInterrupt: true}}
	svc.SetSettingsSource(source)
	if !svc.VoiceInterruptEnabled(context.Background()) {
		t.Fatal("the Admin turned it on")
	}
}
