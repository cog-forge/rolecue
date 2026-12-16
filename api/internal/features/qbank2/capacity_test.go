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

// Expired capacity archives at most what it added: a limit lowered for another reason archives nothing.
func TestOverLimitArchivesNoMoreThanWhatExpired(t *testing.T) {
	for name, tc := range map[string]struct{ active, limit, lapsed, want int64 }{
		"over by less than what expired": {150, 100, 100, 50},
		"over by more than what expired": {400, 100, 100, 100},
		"within the limit":               {80, 100, 100, 0},
		"nothing expired":                {400, 100, 0, 0},
	} {
		if got := overLimit(tc.active, tc.limit, tc.lapsed); got != tc.want {
			t.Errorf("%s: %d, want %d", name, got, tc.want)
		}
	}
}
