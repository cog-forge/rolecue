package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type liveSource struct{ values bizsettings.Values }

func (s *liveSource) Current(context.Context) bizsettings.Values { return s.values }

func TestLiveBankSizeReplacesTheStartupSize(t *testing.T) {
	gen := &fakeGenerator{}
	gen.fn = func(int) (domain.GenerationCandidate, error) { return bankFor(gen.gotIn, 10, 10, 10), nil }
	svc := newService(t, readyRepo(), gen, 0, 20)
	svc.SetSettingsSource(&liveSource{values: bizsettings.Values{QuestionBankSize: 30, MinQuestionsPerTopic: 5}})

	got, err := svc.DraftPracticeBank(context.Background(), uuid.New(), uuid.New(), roadmapTopics(3))
	if err != nil {
		t.Fatal(err)
	}
	if gen.gotNum != 30 || len(got) != 30 {
		t.Fatalf("asked for %d, got %d, want the live 30 and not the startup 20", gen.gotNum, len(got))
	}
}

func TestLiveBankSizeOfZeroTurnsGenerationOff(t *testing.T) {
	gen := &fakeGenerator{}
	svc := newService(t, readyRepo(), gen, 0, 20)
	svc.SetSettingsSource(&liveSource{values: bizsettings.Values{QuestionBankSize: 0}})
	_, err := svc.DraftPracticeBank(context.Background(), uuid.New(), uuid.New(), roadmapTopics(3))
	if !apperror.IsCode(err, apperror.CodeQuestionBankUnavailable) {
		t.Fatalf("err = %v, want QUESTION_BANK_UNAVAILABLE", err)
	}
}

func TestLiveBankSizeOnWhenTheStartupSizeWasOff(t *testing.T) {
	gen := &fakeGenerator{}
	gen.fn = func(int) (domain.GenerationCandidate, error) { return bankFor(gen.gotIn, 10, 10), nil }
	svc := newService(t, readyRepo(), gen, 0, 0)
	svc.SetSettingsSource(&liveSource{values: bizsettings.Values{QuestionBankSize: 20, MinQuestionsPerTopic: 5}})
	if _, err := svc.DraftPracticeBank(context.Background(), uuid.New(), uuid.New(), roadmapTopics(2)); err != nil {
		t.Fatalf("an Admin must be able to turn generation on: %v", err)
	}
}

func TestAHigherPerTopicMinimumRaisesTheBankAndEnforcesIt(t *testing.T) {
	gen := &fakeGenerator{}
	gen.fn = func(int) (domain.GenerationCandidate, error) { return bankFor(gen.gotIn, 8, 8, 8, 8), nil }
	svc := newService(t, readyRepo(), gen, 0, 20)
	svc.SetSettingsSource(&liveSource{values: bizsettings.Values{QuestionBankSize: 20, MinQuestionsPerTopic: 8}})

	got, err := svc.DraftPracticeBank(context.Background(), uuid.New(), uuid.New(), roadmapTopics(4))
	if err != nil {
		t.Fatal(err)
	}
	// 4 topics x 8 questions = 32, more than the configured 20.
	if gen.gotNum != 32 || len(got) != 32 {
		t.Fatalf("asked for %d, got %d, want 32", gen.gotNum, len(got))
	}
	if gen.gotIn.MinPerTopic != 8 {
		t.Fatalf("the generation input carries MinPerTopic %d, want 8", gen.gotIn.MinPerTopic)
	}
}

func TestATopicBelowTheLivePerTopicMinimumIsInvalidOutput(t *testing.T) {
	gen := &fakeGenerator{}
	// Six questions per topic satisfies the default 5 but not the live 8.
	gen.fn = func(int) (domain.GenerationCandidate, error) { return bankFor(gen.gotIn, 6, 6), nil }
	svc := newService(t, readyRepo(), gen, 0, 12)
	svc.SetSettingsSource(&liveSource{values: bizsettings.Values{QuestionBankSize: 12, MinQuestionsPerTopic: 8}})
	if _, err := svc.DraftPracticeBank(context.Background(), uuid.New(), uuid.New(), roadmapTopics(2)); err == nil {
		t.Fatal("a topic with fewer questions than the live minimum must be refused")
	}
}

func TestTopicTopUpIsRaisedToTheLivePerTopicMinimum(t *testing.T) {
	gen := &fakeGenerator{}
	gen.fn = func(int) (domain.GenerationCandidate, error) { return bankFor(gen.gotIn, 7), nil }
	svc := newService(t, readyRepo(), gen, 0, 20)
	svc.SetSettingsSource(&liveSource{values: bizsettings.Values{QuestionBankSize: 20, MinQuestionsPerTopic: 7}})
	topic := roadmapTopics(1)[0]
	if _, err := svc.DraftTopicQuestions(context.Background(), uuid.New(), uuid.New(), topic, 1); err != nil {
		t.Fatal(err)
	}
	if gen.gotNum != 7 {
		t.Fatalf("asked for %d, want a top-up of at least the live minimum 7", gen.gotNum)
	}
}
