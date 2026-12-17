package service

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/google/uuid"
)

type postingRepository struct {
	*applyRepository
	posting domain.CandidatePosting
	err     error
}

func (r postingRepository) CandidatePosting(context.Context, uuid.UUID, uuid.UUID) (domain.CandidatePosting, error) {
	return r.posting, r.err
}

// The applicant keeps reading what the posting published, whatever its intake state.
func TestGetMineCarriesThePostingContent(t *testing.T) {
	duration := int32(30)
	repo := postingRepository{applyRepository: newApplyRepository(), posting: domain.CandidatePosting{
		InterviewDuration: &duration, RawText: "Build APIs",
		Requirements: []domain.CandidateRequirement{{Name: "Go", Type: "required"}},
	}}
	svc, err := New(repo, newApplyCVStore())
	if err != nil {
		t.Fatal(err)
	}
	got, err := svc.GetMine(context.Background(), candidateID, candidateRole, uuid.New())
	if err != nil {
		t.Fatal(err)
	}
	if got.Posting == nil || got.Posting.RawText != "Build APIs" || len(got.Posting.Requirements) != 1 || *got.Posting.InterviewDuration != 30 {
		t.Fatalf("posting = %+v", got.Posting)
	}

	// It is extra reading: failing to read it keeps the Application readable.
	repo.err = errors.New("database is down")
	svc, err = New(repo, newApplyCVStore())
	if err != nil {
		t.Fatal(err)
	}
	if got, err = svc.GetMine(context.Background(), candidateID, candidateRole, uuid.New()); err != nil || got.Posting != nil {
		t.Fatalf("posting = %+v, err = %v", got.Posting, err)
	}
}
