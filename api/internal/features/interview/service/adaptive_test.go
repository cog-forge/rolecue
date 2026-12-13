package service

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/google/uuid"
)

func (f *fakeRepository) ChooseNext(context.Context, uuid.UUID, uuid.UUID) (bool, error) {
	f.chooseCalls++
	return true, f.chooseErr
}

// endedCoreQuestion drives the end of a core question the way the live engine does: the answer is stored,
// then the follow-up step finds nothing to ask (no decider) and settles the question.
func endedCoreQuestion(t *testing.T, svc *Service) error {
	t.Helper()
	_, err := svc.FollowUp(context.Background(), candidateID, "candidate", sessionID)
	return err
}

func TestAnEndedCoreQuestionAsksTheRepositoryToChooseTheNextPosition(t *testing.T) {
	repo := &fakeRepository{}
	svc := newTestService(t, repo, Settings{})
	if err := endedCoreQuestion(t, svc); err != nil {
		t.Fatal(err)
	}
	if repo.chooseCalls != 1 {
		t.Fatalf("ChooseNext calls = %d, want 1", repo.chooseCalls)
	}
}

func TestTheAdminSwitchOffAsksExactlyThePlan(t *testing.T) {
	repo := &fakeRepository{}
	svc := newTestService(t, repo, Settings{})
	source := &switchable{values: bizsettings.Values{AdaptiveInterview: false}}
	svc.SetSettingsSource(source)
	if err := endedCoreQuestion(t, svc); err != nil {
		t.Fatal(err)
	}
	if repo.chooseCalls != 0 {
		t.Fatalf("ChooseNext calls = %d with the switch off, want 0", repo.chooseCalls)
	}
	// The switch is read when each question ends: turned on, the next one decides.
	source.values.AdaptiveInterview = true
	if err := endedCoreQuestion(t, svc); err != nil {
		t.Fatal(err)
	}
	if repo.chooseCalls != 1 {
		t.Fatalf("ChooseNext calls = %d after the switch went on, want 1", repo.chooseCalls)
	}
}

func TestAFailedChoiceNeverFailsTheInterview(t *testing.T) {
	repo := &fakeRepository{chooseErr: errors.New("database is down")}
	svc := newTestService(t, repo, Settings{})
	if err := endedCoreQuestion(t, svc); err != nil {
		t.Fatalf("FollowUp = %v, want the interview to go on with the plan", err)
	}
	if repo.chooseCalls != 1 {
		t.Fatalf("ChooseNext calls = %d", repo.chooseCalls)
	}
}

func TestNoChoiceIsMadeWhenTheEarlyStopEndsTheSession(t *testing.T) {
	repo := &fakeRepository{
		signals:    []domain.Signal{domain.SignalWeak, domain.SignalWeak, domain.SignalWeak},
		getSession: domain.Session{QuestionCount: 4, AnsweredCount: 3},
	}
	svc := newTestService(t, repo, Settings{})
	if err := endedCoreQuestion(t, svc); !errors.Is(err, domain.ErrInterviewCompleted) {
		t.Fatalf("FollowUp = %v, want the session to stop early", err)
	}
	if repo.chooseCalls != 0 {
		t.Fatalf("ChooseNext calls = %d after the session ended, want 0", repo.chooseCalls)
	}
}
