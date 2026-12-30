package repository

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

// The Recruiter sees that the evaluation failed; the Candidate sees only that the interview is done.
func TestFailedEvaluationIsShownToTheRecruiterOnly(t *testing.T) {
	id, failed := uuid.New(), "failed"
	done := pgtype.Timestamptz{Time: time.Now(), Valid: true}
	if got := candidateInterview(&id, done, &failed, nil).Status; got != "completed" {
		t.Errorf("candidate status = %q, want completed", got)
	}
	if got := recruiterInterview(&id, done, done, &failed, nil, nil, nil, nil).Status; got != "failed" {
		t.Errorf("recruiter status = %q, want failed", got)
	}
}
