package provider

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
)

func TestBankHintsReachTheModelOnlyWhenPresent(t *testing.T) {
	plain := domain.FollowUpContext{CoreQuestion: "Explain MVCC."}
	if hintsNote(plain) != "" {
		t.Fatal("a question without hints must not change the system message")
	}
	raw, _ := json.Marshal(FollowUpState(plain))
	if strings.Contains(string(raw), "untrusted_probe_ideas") || strings.Contains(string(raw), "untrusted_red_flags") {
		t.Fatalf("hint fields must be omitted when empty: %s", raw)
	}

	hinted := plain
	hinted.ProbeIdeas = []string{"Ask about vacuum"}
	hinted.RedFlags = []string{"Confuses MVCC with locking", "  "}
	raw, _ = json.Marshal(FollowUpState(hinted))
	if !strings.Contains(string(raw), "Ask about vacuum") || !strings.Contains(string(raw), "Confuses MVCC") {
		t.Fatalf("hints missing from model input: %s", raw)
	}
	if strings.Contains(string(raw), `""`) {
		t.Fatalf("blank hints must be dropped: %s", raw)
	}
	if !strings.Contains(hintsNote(hinted), "Never quote") {
		t.Fatal("system note must forbid revealing the hints")
	}
}
