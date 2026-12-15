package service

import (
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
)

// The decision gate is checked with the database clock, so the detail must judge CanDecide by it too.
func TestDecisionClockPrefersTheDatabaseClock(t *testing.T) {
	dbNow := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	if got := decisionClock(domain.DetailRecord{DBNow: dbNow}); !got.Equal(dbNow) {
		t.Fatalf("clock = %v, want the database clock %v", got, dbNow)
	}
	before := time.Now()
	if got := decisionClock(domain.DetailRecord{}); got.Before(before) {
		t.Fatalf("clock = %v, want the service clock when the database clock is unknown", got)
	}
}
