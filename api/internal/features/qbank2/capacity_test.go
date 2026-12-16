package qbank2

import (
	"testing"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

func TestCheckCapacityReplayRejectsCoinMismatch(t *testing.T) {
	if err := checkCapacityReplay(2, 2); err != nil {
		t.Fatalf("matching replay should succeed, got %v", err)
	}
	err := checkCapacityReplay(2, 5)
	if !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("mismatched replay = %v, want VALIDATION_ERROR", err)
	}
}
