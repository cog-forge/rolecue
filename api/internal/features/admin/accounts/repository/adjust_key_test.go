package repository

import (
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestAdminAdjustmentKeyScopesByTargetUserAndKeepsPrefix(t *testing.T) {
	userA := uuid.MustParse("11111111-1111-4111-8111-111111111111")
	userB := uuid.MustParse("22222222-2222-4222-8222-222222222222")
	clientKey := "same-client-key-1234"

	keyA := adminAdjustmentKey(userA, clientKey)
	keyB := adminAdjustmentKey(userB, clientKey)

	if !strings.HasPrefix(keyA, "adj1:") || !strings.HasPrefix(keyB, "adj1:") {
		t.Fatalf("keys must keep adj1: prefix: %q, %q", keyA, keyB)
	}
	if keyA == keyB {
		t.Fatalf("distinct users with the same client key must not collide: %q", keyA)
	}
	if keyA != adminAdjustmentKey(userA, clientKey) {
		t.Fatalf("same user and key must be deterministic")
	}
}
