//go:build integration

package tests

import (
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/features/application/repository"
	"github.com/google/uuid"
)

// eligible makes the Application wait for its interview with the given deadline.
func (s *seed) eligible(applicationID uuid.UUID, deadline time.Time) {
	s.t.Helper()
	s.exec(`UPDATE public.applications SET status = 'interview_eligible', interview_deadline = $2 WHERE id = $1`, applicationID, deadline)
}

func TestClaimInterviewRemindersReturnsEachDueApplicationOnce(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	repo := repository.NewRepository(pool)
	owner := s.user("recruiter")
	postingID := s.posting(owner, "open", nil)
	now := time.Now().UTC().Truncate(time.Second)

	due := s.application(postingID, s.user("candidate"))
	s.eligible(due, now.Add(3*time.Hour))
	farAway := s.application(postingID, s.user("candidate"))
	s.eligible(farAway, now.Add(10*time.Hour))
	expired := s.application(postingID, s.user("candidate"))
	s.eligible(expired, now.Add(-time.Hour))
	notWaiting := s.application(postingID, s.user("candidate")) // still pending: no deadline, not interview_eligible
	alreadyReminded := s.application(postingID, s.user("candidate"))
	s.eligible(alreadyReminded, now.Add(2*time.Hour))
	s.exec(`UPDATE public.applications SET interview_reminder_sent_at = now() WHERE id = $1`, alreadyReminded)

	var updatedBefore time.Time
	if err := pool.QueryRow(ctx, `SELECT updated_at FROM public.applications WHERE id = $1`, due).Scan(&updatedBefore); err != nil {
		t.Fatal(err)
	}

	// Eight overlapping passes: the due Application goes to exactly one of them.
	var mu sync.Mutex
	claims := map[uuid.UUID]int{}
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ids, err := repo.ClaimInterviewReminders(ctx, now, 6*time.Hour)
			if err != nil {
				t.Error(err)
				return
			}
			mu.Lock()
			defer mu.Unlock()
			for _, id := range ids {
				claims[id]++
			}
		}()
	}
	wg.Wait()

	if claims[due] != 1 {
		t.Fatalf("the due Application was claimed %d times, want exactly once", claims[due])
	}
	for name, id := range map[string]uuid.UUID{"far away": farAway, "expired": expired, "not waiting": notWaiting, "already reminded": alreadyReminded} {
		if claims[id] != 0 {
			t.Errorf("%s Application was claimed %d times, want never", name, claims[id])
		}
	}

	again, err := repo.ClaimInterviewReminders(ctx, now.Add(time.Minute), 6*time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	if idIn(again, due) {
		t.Fatal("a later pass claimed the Application again")
	}

	var sentAt *time.Time
	var updatedAfter time.Time
	if err := pool.QueryRow(ctx, `SELECT interview_reminder_sent_at, updated_at FROM public.applications WHERE id = $1`, due).Scan(&sentAt, &updatedAfter); err != nil {
		t.Fatal(err)
	}
	if sentAt == nil || !updatedAfter.Equal(updatedBefore) {
		t.Fatalf("reminder sent at %v, updated_at %v -> %v; want it set and updated_at untouched", sentAt, updatedBefore, updatedAfter)
	}
}

func TestPostingClosedByTheTransactionIsRecordedWithItsRefund(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool)
	owner, postingID := fundedPosting(t, ctx, s, svc, 100, 5)
	s.application(postingID, s.user("candidate"))

	ctx, log := domain.NewCloseLog(ctx)
	closure, err := repository.NewRepository(pool).CloseIntake(ctx, owner, postingID)
	if err != nil || closure.Status != "closed" {
		t.Fatalf("CloseIntake() = %+v, %v, want closed", closure, err)
	}
	if got := log.Closed(); len(got) != 1 || got[0] != (domain.ClosedPosting{PostingID: postingID, RefundedCoins: 5}) {
		t.Fatalf("close log = %+v, want the posting with 5 refunded coins", got)
	}

	contexts, err := repository.NewRepository(pool).PostingNoticeContexts(ctx, []uuid.UUID{postingID})
	if err != nil || len(contexts) != 1 || contexts[0].Title != "app posting" || contexts[0].RecruiterEmail != storedEmail(t, s, owner) {
		t.Fatalf("PostingNoticeContexts() = %+v, %v", contexts, err)
	}
}

func TestAPostingThatDoesNotCloseIsNotRecorded(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool)
	owner, postingID := fundedPosting(t, ctx, s, svc, 100, 5)
	live := s.application(postingID, s.user("candidate"))
	approve(t, ctx, svc, owner, postingID, live) // an approved Application keeps the posting alive after intake closes

	ctx, log := domain.NewCloseLog(ctx)
	closure, err := repository.NewRepository(pool).CloseIntake(ctx, owner, postingID)
	if err != nil || closure.Status != "intake_closed" {
		t.Fatalf("CloseIntake() = %+v, %v, want intake_closed", closure, err)
	}
	if got := log.Closed(); len(got) != 0 {
		t.Fatalf("close log = %+v, want nothing", got)
	}
}

// An Application whose reminder the mail queue could not take is given back, and the next claim returns it.
func TestReleasedReminderIsClaimedAgain(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	repo := repository.NewRepository(pool)
	postingID := s.posting(s.user("recruiter"), "open", nil)
	now := time.Now().UTC().Truncate(time.Second)
	due := s.application(postingID, s.user("candidate"))
	s.eligible(due, now.Add(2*time.Hour))

	first, err := repo.ClaimInterviewReminders(ctx, now, 6*time.Hour)
	if err != nil || !idIn(first, due) {
		t.Fatalf("first claim = %v, %v; want the Application", first, err)
	}
	if again, err := repo.ClaimInterviewReminders(ctx, now, 6*time.Hour); err != nil || idIn(again, due) {
		t.Fatalf("a claimed Application came back: %v, %v", again, err)
	}

	if err := repo.ReleaseInterviewReminders(ctx, []uuid.UUID{due}); err != nil {
		t.Fatal(err)
	}
	retried, err := repo.ClaimInterviewReminders(ctx, now.Add(time.Minute), 6*time.Hour)
	if err != nil || !idIn(retried, due) {
		t.Fatalf("claim after release = %v, %v; want the Application again", retried, err)
	}
	if err := repo.ReleaseInterviewReminders(ctx, nil); err != nil {
		t.Fatalf("releasing nothing = %v, want nil", err)
	}
}
