package service

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/google/uuid"
)

// fakePreparer records the sessions it was asked to grade early (KAN-393) and how many end calls had been made
// by then.
type fakePreparer struct {
	mu       sync.Mutex
	calls    []uuid.UUID
	endsSeen []int
	repo     *fakeRepository
}

func (p *fakePreparer) PrepareGrades(_ context.Context, interviewID uuid.UUID) {
	p.mu.Lock()
	p.calls = append(p.calls, interviewID)
	if p.repo != nil {
		p.endsSeen = append(p.endsSeen, p.repo.completeCalls)
	}
	p.mu.Unlock()
}

func (p *fakePreparer) count() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return len(p.calls)
}

func TestSettleCoreQuestionPreparesGrades(t *testing.T) {
	repo := &fakeRepository{}
	svc := newTestService(t, repo, Settings{})
	preparer := &fakePreparer{}
	svc.SetGradePreparer(preparer)
	if err := endedCoreQuestion(t, svc); err != nil {
		t.Fatal(err)
	}
	if preparer.count() != 1 || preparer.calls[0] != sessionID {
		t.Fatalf("PrepareGrades calls = %v, want one for the session", preparer.calls)
	}
}

// The early stop ends the session after the question ended: its grade must already be on its way.
func TestGradesArePreparedBeforeTheEarlyStop(t *testing.T) {
	repo := &fakeRepository{
		signals:    []domain.Signal{domain.SignalWeak, domain.SignalWeak, domain.SignalWeak},
		getSession: domain.Session{QuestionCount: 4, AnsweredCount: 3},
	}
	svc := newTestService(t, repo, Settings{})
	preparer := &fakePreparer{repo: repo}
	svc.SetGradePreparer(preparer)
	if err := endedCoreQuestion(t, svc); !errors.Is(err, domain.ErrInterviewCompleted) {
		t.Fatalf("FollowUp = %v, want the session to stop early", err)
	}
	if preparer.count() != 1 || preparer.endsSeen[0] != 0 || repo.completeCalls != 1 {
		t.Fatalf("prepare calls = %d, ends seen = %v, ends = %d; want the grade prepared before the end", preparer.count(), preparer.endsSeen, repo.completeCalls)
	}
}

func TestSkippingACoreQuestionPreparesNothing(t *testing.T) {
	repo := &fakeRepository{}
	svc := newTestService(t, repo, Settings{})
	preparer := &fakePreparer{}
	svc.SetGradePreparer(preparer)
	core := domain.AskedQuestion{Position: 1, QuestionNumber: 1, Kind: domain.TurnCore, Text: "Q"}
	if _, err := svc.Skip(context.Background(), candidateID, "candidate", sessionID, core); err != nil {
		t.Fatal(err)
	}
	if preparer.count() != 0 {
		t.Fatalf("PrepareGrades calls = %d after a skipped core question, want 0 (it counts 0 without a call)", preparer.count())
	}
	followUp := domain.AskedQuestion{Position: 2, QuestionNumber: 1, Kind: domain.TurnFollowUp, Text: "F"}
	if _, err := svc.Skip(context.Background(), candidateID, "candidate", sessionID, followUp); err != nil {
		t.Fatal(err)
	}
	waitPrepared(t, preparer, 1)
}

func waitPrepared(t *testing.T, preparer *fakePreparer, want int) {
	t.Helper()
	deadline := time.Now().Add(time.Second)
	for preparer.count() != want {
		if time.Now().After(deadline) {
			t.Fatalf("PrepareGrades calls = %d, want %d", preparer.count(), want)
		}
		time.Sleep(5 * time.Millisecond)
	}
}
