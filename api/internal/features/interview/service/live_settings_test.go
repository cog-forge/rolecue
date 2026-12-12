package service

import (
	"context"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/google/uuid"
)

// switchable is a settings source a test can change between calls, like an Admin save between two requests.
type switchable struct{ values bizsettings.Values }

func (s *switchable) Current(context.Context) bizsettings.Values { return s.values }

func liveValues() bizsettings.Values {
	return bizsettings.Values{
		PracticePriceCoins: 9, CoreQuestions: 4, FollowUpsPerQuestion: 2, AbandonedSessionMinutes: 30,
	}
}

func TestPracticeStartChargesTheLivePriceAndUsesTheLiveQuestionLimit(t *testing.T) {
	repo := &fakeRepository{createSession: practiceSession(), createCreated: true}
	svc := newTestService(t, repo, Settings{QuestionLimit: 8})
	source := &switchable{values: liveValues()}
	svc.SetSettingsSource(source)
	profile := profileID

	if _, _, err := svc.Create(context.Background(), candidateID, "candidate", domain.CreateInput{Type: domain.TypePractice, RoleProfileID: &profile}); err != nil {
		t.Fatal(err)
	}
	if repo.createParams.PracticeCoins != 9 || repo.createParams.QuestionLimit != 4 {
		t.Fatalf("params = %+v, want the live price 9 and limit 4, not the startup 5 and 8", repo.createParams)
	}

	// An Admin save is picked up by the next start with no restart.
	source.values.PracticePriceCoins, source.values.CoreQuestions = 0, 6
	if _, _, err := svc.Create(context.Background(), candidateID, "candidate", domain.CreateInput{Type: domain.TypePractice, RoleProfileID: &profile}); err != nil {
		t.Fatal(err)
	}
	if repo.createParams.PracticeCoins != 0 || repo.createParams.QuestionLimit != 6 {
		t.Fatalf("params = %+v, want a free practice and limit 6", repo.createParams)
	}
}

func TestWithoutALiveSourceTheStartupSettingsStand(t *testing.T) {
	repo := &fakeRepository{createSession: practiceSession(), createCreated: true}
	svc := newTestService(t, repo, Settings{QuestionLimit: 3})
	profile := profileID
	if _, _, err := svc.Create(context.Background(), candidateID, "candidate", domain.CreateInput{Type: domain.TypePractice, RoleProfileID: &profile}); err != nil {
		t.Fatal(err)
	}
	if repo.createParams.PracticeCoins != domain.PracticeInterviewCoins || repo.createParams.QuestionLimit != 3 {
		t.Fatalf("params = %+v", repo.createParams)
	}
}

func TestRecruitmentStartStaysFreeWhateverThePracticePrice(t *testing.T) {
	repo := &fakeRepository{createSession: recruitmentSession(), createCreated: true}
	svc := newTestService(t, repo, Settings{})
	svc.SetSettingsSource(&switchable{values: liveValues()})
	application := applicationID
	if _, _, err := svc.Create(context.Background(), candidateID, "candidate", domain.CreateInput{Type: domain.TypeRecruitment, ApplicationID: &application}); err != nil {
		t.Fatal(err)
	}
	if repo.createParams.PracticeCoins != 0 {
		t.Fatalf("PracticeCoins = %d for a recruitment session, want 0", repo.createParams.PracticeCoins)
	}
}

func TestFollowUpLimitFollowsTheLiveSetting(t *testing.T) {
	svc, repo := followUpService(t, &scriptedDecider{proposal: domain.FollowUpProposal{FollowUp: false}}, 1)
	source := &switchable{values: liveValues()}
	svc.SetSettingsSource(source)

	if _, err := svc.FollowUp(context.Background(), candidateID, "candidate", sessionID); err != nil {
		t.Fatal(err)
	}
	if repo.followUpLimit != 2 {
		t.Fatalf("limit = %d, want the live 2, not the startup 1", repo.followUpLimit)
	}

	// An older saved row may hold 0: follow-ups can no longer be turned off, so it asks one (KAN-392).
	source.values.FollowUpsPerQuestion = 0
	if _, err := svc.FollowUp(context.Background(), candidateID, "candidate", sessionID); err != nil {
		t.Fatal(err)
	}
	if repo.followUpLimit != 1 {
		t.Fatalf("limit = %d, want 1: a saved 0 must not turn follow-ups off", repo.followUpLimit)
	}
	source.values.FollowUpsPerQuestion = 3
	if _, err := svc.FollowUp(context.Background(), candidateID, "candidate", sessionID); err != nil {
		t.Fatal(err)
	}
	if repo.followUpLimit != 3 {
		t.Fatalf("limit = %d, want 3", repo.followUpLimit)
	}
}

func TestStartupFollowUpsOffCanBeTurnedOnByAnAdmin(t *testing.T) {
	pending := pendingSlot()
	repo := &fakeRepository{followUpPending: &pending}
	svc := newTestService(t, repo, Settings{FollowUpLimit: 0})
	svc.SetFollowUpDecider(&scriptedDecider{})
	svc.SetSettingsSource(&switchable{values: liveValues()})
	if _, err := svc.FollowUp(context.Background(), candidateID, "candidate", sessionID); err != nil {
		t.Fatal(err)
	}
	if repo.followUpCalls != 1 || repo.followUpLimit != 2 {
		t.Fatalf("calls = %d limit = %d, want follow-ups on at the live limit 2", repo.followUpCalls, repo.followUpLimit)
	}
}

func TestAbandonIdleUsesTheLiveTimeout(t *testing.T) {
	now := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)
	repo := &fakeRepository{completeSession: practiceSession(), completeEnded: true, abandonRefs: []domain.SessionRef{{ID: uuid.New(), CandidateID: candidateID}}}
	svc := newTestService(t, repo, Settings{AbandonTimeout: 15 * time.Minute})
	svc.SetSettingsSource(&switchable{values: liveValues()})

	if _, err := svc.AbandonIdle(context.Background(), now); err != nil {
		t.Fatal(err)
	}
	if want := now.Add(-30 * time.Minute); !repo.abandonIdleBefore.Equal(want) {
		t.Fatalf("idle before %v, want the live 30 minutes: %v", repo.abandonIdleBefore, want)
	}
}

func TestAbandonIdleStaysOffWhenNeitherSourceNorStartupSetATimeout(t *testing.T) {
	repo := &fakeRepository{abandonRefs: []domain.SessionRef{{ID: uuid.New(), CandidateID: candidateID}}}
	svc := newTestService(t, repo, Settings{})
	ended, err := svc.AbandonIdle(context.Background(), time.Now())
	if err != nil || ended != 0 {
		t.Fatalf("ended %d, %v", ended, err)
	}
}
