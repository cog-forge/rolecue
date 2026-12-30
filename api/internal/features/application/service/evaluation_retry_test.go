package service

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type retryRepository struct {
	Repository
	queued bool
	calls  int
}

func (r *retryRepository) ResetFailedEvaluation(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) (bool, error) {
	r.calls++
	return r.queued, nil
}

func TestRetryEvaluation(t *testing.T) {
	tests := []struct {
		name   string
		role   string
		queued bool
		want   apperror.Code
	}{
		{"queues a failed evaluation", recruiterRole, true, ""},
		{"nothing failed or not the recruiter's posting", recruiterRole, false, apperror.CodeEvaluationNotRetryable},
		{"a candidate cannot ask", "candidate", true, apperror.CodeForbidden},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			repo := &retryRepository{queued: tt.queued}
			err := (&Service{repository: repo}).RetryEvaluation(context.Background(), uuid.New(), tt.role, uuid.New(), uuid.New())
			var appErr *apperror.AppError
			if tt.want == "" {
				if err != nil || repo.calls != 1 {
					t.Fatalf("err = %v, calls = %d", err, repo.calls)
				}
				return
			}
			if !errors.As(err, &appErr) || appErr.Code != tt.want {
				t.Fatalf("err = %v, want %s", err, tt.want)
			}
		})
	}
}
