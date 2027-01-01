package service

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
	"github.com/google/uuid"
)

func TestApproveLogsDecisionWithoutReason(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	svc, logs := newObservedService(t, repo)
	adminID := uuid.New()
	if _, err := svc.Approve(context.Background(), adminID, "admin", repo.posting.ID, 0); err != nil {
		t.Fatalf("Approve: %v", err)
	}
	entries := logs.FilterMessage("job posting moderated").All()
	if len(entries) != 1 {
		t.Fatalf("decision logged %d times, want 1", len(entries))
	}
	fields := entries[0].ContextMap()
	if fields["op"] != "moderation.decide" || fields["admin_id"] != adminID.String() || fields["status"] != "open" {
		t.Fatalf("decision fields = %v", fields)
	}
	if _, ok := fields["reason_length"]; ok {
		t.Fatal("an approval must not carry a reason length")
	}
	if _, ok := fields["rule_ids"]; ok {
		t.Fatal("an approval must not carry rules")
	}
}

func TestRejectLogsReasonLengthNeverText(t *testing.T) {
	repo := postingIn(domain.PostingStatusPending)
	svc, logs := newObservedService(t, repo)
	reason := "SENTINEL-REASON-7f3a: the salary range is missing"
	if _, err := svc.Reject(context.Background(), uuid.New(), "admin", repo.posting.ID, 0, reason, []string{"JP-09", "JP-08"}); err != nil {
		t.Fatalf("Reject: %v", err)
	}
	entries := logs.FilterMessage("job posting moderated").All()
	if len(entries) != 1 {
		t.Fatalf("decision logged %d times, want 1", len(entries))
	}
	fields := entries[0].ContextMap()
	if fields["status"] != "rejected" || fields["reason_length"] != int64(utf8.RuneCountInString(reason)) {
		t.Fatalf("rejection fields = %v", fields)
	}
	if got := fmt.Sprint(fields["rule_ids"]); got != "[JP-08 JP-09]" {
		t.Fatalf("logged rules = %s, want the cited rules", got)
	}
	for _, entry := range logs.All() {
		if text := fmt.Sprint(entry.Message, entry.ContextMap()); strings.Contains(text, "SENTINEL") || strings.Contains(text, "salary") {
			t.Fatalf("reject reason reached the log: %s", text)
		}
	}
}
