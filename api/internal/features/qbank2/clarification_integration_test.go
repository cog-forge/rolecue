//go:build integration

package qbank2_test

import (
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// The recruiter's approved explanation of a question (KAN-414, migration 000081): set, replace, clear, limits.
func TestClarificationFieldSetsReplacesAndClears(t *testing.T) {
	ctx, pool, svc, core := setup(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	q := mustCreate(t, ctx, core, owner, "Explain how a rate limiter keeps one caller from flooding an API.")
	item, err := svc.Get(ctx, owner, "recruiter", q.ID.String())
	if err != nil {
		t.Fatal(err)
	}
	if item.Clarification != nil {
		t.Fatalf("a new question has no clarification: %v", *item.Clarification)
	}

	text := "  We are asking what a rate limiter does and where it sits, not for a specific algorithm.  "
	item, err = svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: item.UpdatedAt, SetClarification: true, Clarification: &text})
	if err != nil {
		t.Fatalf("set: %v", err)
	}
	if item.Clarification == nil || *item.Clarification != strings.TrimSpace(text) {
		t.Fatalf("stored = %v", item.Clarification)
	}

	// The activity history records the change.
	events, err := svc.Events(ctx, owner, "recruiter", q.ID)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, e := range events {
		if e.Field != nil && *e.Field == "clarification" {
			found = true
		}
	}
	if !found {
		t.Fatalf("no clarification event in %d events", len(events))
	}

	// Clearing: null and a blank text both remove it.
	for _, clear := range []*string{nil, ptr("   ")} {
		item, err = svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: item.UpdatedAt, SetClarification: true, Clarification: &text})
		if err != nil {
			t.Fatal(err)
		}
		item, err = svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: item.UpdatedAt, SetClarification: true, Clarification: clear})
		if err != nil || item.Clarification != nil {
			t.Fatalf("clear with %v: %v %v", clear, err, item.Clarification)
		}
	}

	// 600 characters is the limit.
	long := strings.Repeat("a", 601)
	if _, err := svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: item.UpdatedAt, SetClarification: true, Clarification: &long}); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("601 characters: %v", err)
	}
	ok := strings.Repeat("a", 600)
	if item, err = svc.Patch(ctx, owner, "recruiter", q.ID, qbank2.PatchInput{ExpectedUpdatedAt: item.UpdatedAt, SetClarification: true, Clarification: &ok}); err != nil || len(*item.Clarification) != 600 {
		t.Fatalf("600 characters: %v", err)
	}
}

func ptr(s string) *string { return &s }
