package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type fakeReviewer struct {
	err      error
	calls    int
	posting  domain.ReviewPosting
	language string
}

func (f *fakeReviewer) Review(_ context.Context, posting domain.ReviewPosting, language string) (domain.AIReviewSummary, error) {
	f.calls++
	f.posting, f.language = posting, language
	if f.err != nil {
		return domain.AIReviewSummary{}, f.err
	}
	return domain.AIReviewSummary{Recommendation: domain.RecommendReview, Summary: "Check the salary.", Language: language}, nil
}

func TestReviewWithAIStoresTheReviewWithTheSubmissionItRead(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	repo.posting.SubmissionCount = 3
	s := newService(t, repo)
	reviewer := &fakeReviewer{}
	s.SetAIReviewer(reviewer)
	adminID := uuid.New()
	got, err := s.ReviewWithAI(context.Background(), adminID, "admin", repo.posting.ID, "vi")
	if err != nil {
		t.Fatal(err)
	}
	if reviewer.language != "vi" || reviewer.posting.RawText == nil || *reviewer.posting.RawText != storedText {
		t.Fatalf("the reviewer got language %q and text %v", reviewer.language, reviewer.posting.RawText)
	}
	if !got.CreatedAt.Equal(storedAt) || got.Summary != "Check the salary." {
		t.Fatalf("review = %+v, want the stored time", got)
	}
	if len(repo.saved) != 1 {
		t.Fatalf("stored reviews = %d, want 1", len(repo.saved))
	}
	saved := repo.saved[0]
	if saved.postingID != repo.posting.ID || saved.adminID != adminID || saved.submissionCount != 3 || saved.review.Summary != got.Summary {
		t.Fatalf("stored = %+v", saved)
	}
	if repo.decideCalls != 0 || repo.posting.Status != domain.PostingStatusPending {
		t.Fatal("an AI review decided the posting")
	}
}

// The Admin already waited for the review: losing the row must not lose the answer.
func TestReviewWithAIReturnsTheReviewWhenItCannotBeStored(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	repo.saveErr = errors.New("db down")
	s, logs := newObservedService(t, repo)
	s.SetAIReviewer(&fakeReviewer{})
	before := time.Now()
	got, err := s.ReviewWithAI(context.Background(), uuid.New(), "admin", repo.posting.ID, "en")
	if err != nil {
		t.Fatal(err)
	}
	if got.Summary == "" || got.CreatedAt.Before(before) || got.CreatedAt.After(time.Now()) {
		t.Fatalf("review = %+v, want the review with the current time", got)
	}
	entries := logs.FilterMessage("admin ai review could not be stored").All()
	if len(entries) != 1 || entries[0].ContextMap()["job_posting_id"] != repo.posting.ID.String() {
		t.Fatalf("warning lines = %d, want 1 that names the posting", len(entries))
	}
}

// Outside the review queue the content can change under the same submission_count, so the review is only shown.
func TestReviewWithAIStoresOnlyWhileTheDecisionIsPending(t *testing.T) {
	for _, tt := range []struct {
		name      string
		status    domain.PostingStatus
		submitted bool
	}{
		{"withdrawn", domain.PostingStatusPending, false},
		{"rejected", domain.PostingStatusRejected, false},
		{"open", domain.PostingStatusOpen, true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			repo := postingIn(tt.status)
			repo.posting.ReviewSubmitted = tt.submitted
			s := newService(t, repo)
			s.SetAIReviewer(&fakeReviewer{})
			got, err := s.ReviewWithAI(context.Background(), uuid.New(), "admin", repo.posting.ID, "en")
			if err != nil || got.Summary == "" || got.CreatedAt.IsZero() {
				t.Fatalf("review = %+v err=%v", got, err)
			}
			if len(repo.saved) != 0 {
				t.Fatal("a review was filed under a submission the AI did not read")
			}
		})
	}
}

func TestReviewWithAIFailureStoresNothing(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	s := newService(t, repo)
	_, err := s.ReviewWithAI(context.Background(), uuid.New(), "admin", repo.posting.ID, "en")
	assertCode(t, err, apperror.CodeInternal)
	s.SetAIReviewer(&fakeReviewer{err: errors.New("model down")})
	_, err = s.ReviewWithAI(context.Background(), uuid.New(), "admin", repo.posting.ID, "en")
	assertCode(t, err, apperror.CodeInternal)
	if len(repo.saved) != 0 {
		t.Fatal("a failed review was stored")
	}
}
