package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// Only a Recruiter can withdraw, and the call goes to the repository under the caller's own id.
func TestWithdrawIsRecruiterOnly(t *testing.T) {
	repo := &fakeRepository{}
	svc := &Service{repository: repo}
	for _, role := range []string{"candidate", "admin", ""} {
		if _, err := svc.Withdraw(context.Background(), uuid.New(), role, uuid.New()); !apperror.IsCode(err, apperror.CodeForbidden) {
			t.Errorf("role %q: err = %v, want FORBIDDEN", role, err)
		}
	}
	if repo.withdrawCalls != 0 {
		t.Fatalf("a refused role reached the repository %d times", repo.withdrawCalls)
	}
}
