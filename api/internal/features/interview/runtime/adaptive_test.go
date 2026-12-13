package runtime

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
)

// KAN-394: the question the Candidate hears is the one chosen when the previous core question ended, and the
// Admin switch off asks exactly the plan.

func TestAWeakAnswerMakesTheNextTurnTheChosenVariant(t *testing.T) {
	repo := fourQuestions()
	repo.variants = map[int32]string{2: "Q2 easier variant?"}
	signaler := &scriptedSignaler{labels: []domain.Signal{domain.SignalWeak}}
	c, _, _ := signalHarness(t, repo, noFollowUps(), signaler, nil).connect()

	next, more := c.answer(1, answerText(1))
	if !more || next.Text != "Q2 easier variant?" || next.QuestionNumber != 2 {
		t.Fatalf("next turn = %+v (more %v), want the chosen variant as question 2", next, more)
	}
	if len(repo.chosen) != 1 || repo.chosen[0] != 2 {
		t.Fatalf("decided positions = %v", repo.chosen)
	}
}

func TestTheAdminSwitchOffAsksTheWholePlan(t *testing.T) {
	repo := fourQuestions()
	repo.variants = map[int32]string{2: "Q2 easier variant?"}
	signaler := &scriptedSignaler{labels: []domain.Signal{domain.SignalWeak}}
	live := bizsettings.Static(bizsettings.Values{AdaptiveInterview: false, CoreQuestions: 4, FollowUpsPerQuestion: 1})
	c, _, _ := signalHarness(t, repo, noFollowUps(), signaler, live).connect()

	next, more := c.answer(1, answerText(1))
	if !more || next.Text != "Q2 queues?" {
		t.Fatalf("next turn = %+v (more %v), want the planned question", next, more)
	}
	if len(repo.chosen) != 0 {
		t.Fatalf("decided positions = %v with the switch off", repo.chosen)
	}
}
