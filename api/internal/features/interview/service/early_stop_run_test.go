package service

import (
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
)

// The early stop follows the session: practice (no posting run) uses the default of 3, a recruitment session
// its posting's run, and a posting's -1 never stops the interview early.
func TestTheEarlyStopRunComesFromTheSession(t *testing.T) {
	ptr := func(v int32) *int32 { return &v }
	weak := func(n int) []domain.Signal {
		out := make([]domain.Signal, n)
		for i := range out {
			out[i] = domain.SignalWeak
		}
		return out
	}
	cases := []struct {
		name     string
		run      *int32
		answered int
		stops    bool
	}{
		{"practice stops after three weak", nil, 3, true},
		{"practice goes on after two weak", nil, 2, false},
		{"a posting run of 2 stops after two weak", ptr(2), 2, true},
		{"a posting run of 5 goes on after three weak", ptr(5), 3, false},
		{"a posting run of 5 stops after five weak", ptr(5), 5, true},
		{"an early stop turned off never stops", ptr(domain.EarlyStopDisabled), 7, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			repo := &fakeRepository{
				signals: weak(c.answered),
				getSession: domain.Session{
					QuestionCount: 8, AnsweredCount: int32(c.answered), EarlyStopRun: c.run,
				},
			}
			svc := newTestService(t, repo, Settings{})
			err := endedCoreQuestion(t, svc)
			if stopped := errors.Is(err, domain.ErrInterviewCompleted); stopped != c.stops {
				t.Fatalf("FollowUp = %v, stopped %v, want %v", err, stopped, c.stops)
			}
			if !c.stops && err != nil {
				t.Fatalf("FollowUp = %v, want the session to go on", err)
			}
		})
	}
}
