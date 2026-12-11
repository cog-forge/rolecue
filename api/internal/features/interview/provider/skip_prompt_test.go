package provider

import (
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
)

// KAN-410: an answer that only says the Candidate does not know is not probed, whichever path decides.
func TestFollowUpDecisionsDoNotProbeAnAdmittedGap(t *testing.T) {
	if !strings.Contains(followUpSystemMessage(domain.DefaultBehaviorGuideline()), "does not know or cannot answer") {
		t.Fatal("the deciding prompt does not say it")
	}
	for focus := range decisionYes {
		g := domain.DefaultBehaviorGuideline()
		g.FollowUpFocus = focus
		if no := FollowUpDecisionQuestion(g).No; !strings.Contains(no, "does not know or cannot answer") {
			t.Fatalf("%s: no = %q", focus, no)
		}
	}
}
