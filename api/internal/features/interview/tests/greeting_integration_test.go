//go:build integration

package tests

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
)

// TestDeliverCarriesTheGreetingUntilTheFirstAnswer proves the greeting context comes from the session's
// avatar, the role profile or job posting title and the posting Recruiter's company, and that it is only
// read while nothing is answered.
func TestDeliverCarriesTheGreetingUntilTheFirstAnswer(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool, 2)

	t.Run("practice", func(t *testing.T) {
		candidate := s.user("candidate")
		s.wallet(candidate, 10)
		profile, _ := s.confirmedProfile(candidate, 3)
		session, _, err := svc.Create(ctx, candidate, "candidate", domain.CreateInput{Type: domain.TypePractice, RoleProfileID: &profile})
		if err != nil {
			t.Fatalf("Create: %v", err)
		}
		delivery, err := svc.Deliver(ctx, candidate, "candidate", session.ID)
		if err != nil {
			t.Fatalf("Deliver: %v", err)
		}
		if delivery.Greeting == nil || *delivery.Greeting != (domain.GreetingContext{RoleTitle: "interview test"}) {
			t.Fatalf("greeting without an avatar = %+v", delivery.Greeting)
		}

		avatar := s.avatarOf(candidate)
		s.exec(`UPDATE public.interviews SET avatar_id = $1 WHERE id = $2`, avatar, session.ID)
		delivery, err = svc.Deliver(ctx, candidate, "candidate", session.ID)
		if err != nil {
			t.Fatalf("Deliver: %v", err)
		}
		if delivery.Greeting == nil || delivery.Greeting.InterviewerName != "Test avatar" {
			t.Fatalf("greeting with an avatar = %+v", delivery.Greeting)
		}

		if _, err := svc.AppendTurn(ctx, candidate, "candidate", session.ID, 1, "an answer"); err != nil {
			t.Fatalf("AppendTurn: %v", err)
		}
		delivery, err = svc.Deliver(ctx, candidate, "candidate", session.ID)
		if err != nil {
			t.Fatalf("Deliver: %v", err)
		}
		if delivery.Greeting != nil {
			t.Fatalf("greeting after the first answer = %+v", delivery.Greeting)
		}
	})

	t.Run("recruitment", func(t *testing.T) {
		candidate := s.user("candidate")
		_, posting, _ := s.openPosting(slotOf(2), 3)
		application := s.eligibleApplication(posting, candidate)
		session, _, err := svc.Create(ctx, candidate, "candidate", recruitmentInput(application))
		if err != nil {
			t.Fatalf("Create: %v", err)
		}
		delivery, err := svc.Deliver(ctx, candidate, "candidate", session.ID)
		if err != nil {
			t.Fatalf("Deliver: %v", err)
		}
		want := domain.GreetingContext{RoleTitle: "interview posting", CompanyName: "Interview Test Co"}
		if delivery.Greeting == nil || *delivery.Greeting != want {
			t.Fatalf("recruitment greeting = %+v, want %+v", delivery.Greeting, want)
		}
	})
}
