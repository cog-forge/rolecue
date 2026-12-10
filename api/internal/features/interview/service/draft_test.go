package service

import (
	"context"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

var draftQuestion = domain.AskedQuestion{Position: 1, QuestionNumber: 1, Kind: domain.TurnCore, Text: "Q1"}

func TestSaveDraftNormalisesAndReportsRetakesLeft(t *testing.T) {
	repo := &fakeRepository{}
	svc := newTestService(t, repo, Settings{RetakeLimit: 2})
	draft, err := svc.SaveDraft(context.Background(), candidateID, candidateRole, sessionID, draftQuestion, domain.Take{Text: "  hi\u200b  "})
	if err != nil {
		t.Fatal(err)
	}
	if repo.savedTake.Text != "hi" || repo.savedLimit != 2 || draft.RetakesLeft != 2 {
		t.Fatalf("take=%+v limit=%d draft=%+v", repo.savedTake, repo.savedLimit, draft)
	}
	_, err = svc.SaveDraft(context.Background(), candidateID, candidateRole, sessionID, draftQuestion, domain.Take{Text: "  "})
	assertCode(t, err, apperror.CodeValidation)
	_, err = svc.SaveDraft(context.Background(), candidateID, "recruiter", sessionID, draftQuestion, domain.Take{Text: "hi"})
	assertCode(t, err, apperror.CodeForbidden)
	_, err = svc.ConfirmDraft(context.Background(), candidateID, "recruiter", sessionID, domain.AnswerDraft{Position: 1, Take: 1})
	assertCode(t, err, apperror.CodeForbidden)
}

func TestConfirmDraftEndsATimedOutSession(t *testing.T) {
	deadline := time.Date(2026, 12, 10, 10, 0, 0, 0, time.UTC)
	limit := int32(30)
	session := timedSession(&limit, &deadline)
	repo := &fakeRepository{confirmSession: session, completeSession: session, completeEnded: true}
	svc := newTestService(t, repo, Settings{})
	clockAt(svc, deadline.Add(time.Second))
	if _, err := svc.ConfirmDraft(context.Background(), candidateID, candidateRole, sessionID, domain.AnswerDraft{Position: 1, Take: 2}); err != nil {
		t.Fatal(err)
	}
	if repo.confirmed != [2]int32{1, 2} {
		t.Fatalf("confirmed = %v", repo.confirmed)
	}
	if len(repo.endParams) != 1 || repo.endParams[0].Cause != domain.EndTimeLimit {
		t.Fatalf("end params = %+v; want one EndTimeLimit end after the answer", repo.endParams)
	}
}

func TestDeliverSetsRetakesLeft(t *testing.T) {
	repo := &fakeRepository{getSession: practiceSession(), deliverDelivery: domain.Delivery{Draft: &domain.AnswerDraft{Position: 1, Take: 2}}}
	svc := newTestService(t, repo, Settings{RetakeLimit: 2})
	for name, read := range map[string]func() (domain.Delivery, error){
		"deliver": func() (domain.Delivery, error) {
			return svc.Deliver(context.Background(), candidateID, candidateRole, sessionID)
		},
		"peek": func() (domain.Delivery, error) {
			return svc.Peek(context.Background(), candidateID, candidateRole, sessionID)
		},
	} {
		delivery, err := read()
		if err != nil || delivery.Draft == nil || delivery.Draft.RetakesLeft != 1 {
			t.Fatalf("%s: draft=%+v err=%v", name, delivery.Draft, err)
		}
	}
}

func TestAbandonIdleRemovesStaleDrafts(t *testing.T) {
	now := time.Date(2026, 12, 10, 10, 0, 0, 0, time.UTC)
	for _, timeout := range []time.Duration{15 * time.Minute, 0} {
		repo := &fakeRepository{}
		svc := newTestService(t, repo, Settings{AbandonTimeout: timeout})
		if _, err := svc.AbandonIdle(context.Background(), now); err != nil {
			t.Fatal(err)
		}
		if !repo.staleBefore.Equal(now.Add(-24 * time.Hour)) {
			t.Fatalf("timeout %s: stale before %s", timeout, repo.staleBefore)
		}
	}
}
