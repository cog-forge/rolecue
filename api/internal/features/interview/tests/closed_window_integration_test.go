//go:build integration

package tests

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// A recruitment session whose first question was never delivered has no deadline of its own, so only the
// Application says whether it may still be taken. Once it does not, no read of the session shows the question.
func TestClosedRecruitmentWindowShowsNoQuestion(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool, 3)
	for name, tc := range map[string]struct {
		delivered bool
		close     func(application uuid.UUID)
	}{
		"deadline passed before question 1": {false, s.setDeadlineInPast},
		"rejected before question 1": {false, func(application uuid.UUID) {
			s.exec(`UPDATE public.applications SET status = 'rejected' WHERE id = $1`, application)
		}},
		"rejected after question 1": {true, func(application uuid.UUID) {
			s.exec(`UPDATE public.applications SET status = 'rejected' WHERE id = $1`, application)
		}},
	} {
		t.Run(name, func(t *testing.T) {
			limit := int32(30)
			candidate, application, id := s.timedRecruitment(svc, &limit)
			if tc.delivered {
				if _, err := svc.Deliver(ctx, candidate, "candidate", id); err != nil {
					t.Fatal(err)
				}
			}
			for _, read := range []func() (domain.Session, error){
				func() (domain.Session, error) { return svc.Get(ctx, candidate, "candidate", id) },
				func() (domain.Session, error) { return svc.Resume(ctx, candidate, "candidate", id) },
			} {
				if got, err := read(); err != nil || got.CurrentQuestion == nil {
					t.Fatalf("open window: session = %+v, %v; want question 1", got, err)
				}
			}

			tc.close(application)
			got, err := svc.Get(ctx, candidate, "candidate", id)
			if err != nil || got.ID != id {
				t.Fatalf("Get() = %+v, %v; want the session", got, err)
			}
			if got.CurrentQuestion != nil {
				t.Errorf("Get() shows %q after the window closed", got.CurrentQuestion.Content)
			}
			resumed, err := svc.Resume(ctx, candidate, "candidate", id)
			if codeOf(err) != apperror.CodeApplicationNotEligible || resumed.CurrentQuestion != nil {
				t.Errorf("Resume() = %+v, %v; want APPLICATION_NOT_ELIGIBLE", resumed, err)
			}
			// Starting again answers with the existing session, so it must not show the question either.
			again, _, err := svc.Create(ctx, candidate, "candidate", recruitmentInput(application))
			if err == nil && again.CurrentQuestion != nil {
				t.Errorf("Create() shows %q after the window closed", again.CurrentQuestion.Content)
			}
		})
	}
}
