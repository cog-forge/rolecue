package domain

import (
	"strings"
	"testing"
)

func f(v float64) *float64 { return &v }

func TestVerdictForUsesTheThresholdInclusively(t *testing.T) {
	cases := []struct {
		p    float64
		want Verdict
	}{{0.49, VerdictNoHire}, {0.5, VerdictHire}, {0.92, VerdictHire}, {0, VerdictNoHire}}
	for _, tc := range cases {
		if got := VerdictFor(tc.p, 0.5); got != tc.want {
			t.Fatalf("VerdictFor(%v, 0.5) = %s, want %s", tc.p, got, tc.want)
		}
	}
}

func TestValidateExplanationTrimsAndEnforcesLimits(t *testing.T) {
	got, err := ValidateExplanation(Explanation{
		Summary: "  Solid answers.  ", Strengths: []string{" Clear design. "}, Concerns: nil,
	})
	if err != nil || got.Summary != "Solid answers." || got.Strengths[0] != "Clear design." {
		t.Fatalf("ValidateExplanation() = %+v, %v, want trimmed text", got, err)
	}
	long := strings.Repeat("x", MaxPointRunes+1)
	bad := []Explanation{
		{Summary: "   "},
		{Summary: strings.Repeat("x", MaxSummaryRunes+1)},
		{Summary: "ok", Strengths: []string{""}},
		{Summary: "ok", Concerns: []string{long}},
		{Summary: "ok", Strengths: []string{"a", "b", "c", "d", "e"}},
	}
	for i, e := range bad {
		if _, err := ValidateExplanation(e); err == nil {
			t.Fatalf("case %d: ValidateExplanation() accepted %+v", i, e)
		}
	}
}

func TestExplainFromScoresNamesStrongWeakAndUnassessedMetrics(t *testing.T) {
	e := Evidence{
		OverallScore: 66,
		Metrics: []MetricEvidence{
			{Name: "Technical Accuracy", Score: f(92), Weight: f(60)},
			{Name: "Problem-Solving", Score: f(40), Weight: f(30)},
			{Name: "Communication", Score: f(75), Weight: f(10)},
			{Name: "Teamwork", Score: nil, Weight: f(10)},
			{Name: "Unweighted extra", Score: nil, Weight: f(0)},
		},
		InjectionFlagged: true,
	}
	got := ExplainFromScores(e)
	if !strings.Contains(got.Summary, "66 out of 100") {
		t.Fatalf("summary = %q, want the overall score", got.Summary)
	}
	if len(got.Strengths) != 2 || !strings.HasPrefix(got.Strengths[0], "Technical Accuracy") || !strings.HasPrefix(got.Strengths[1], "Communication") {
		t.Fatalf("strengths = %v, want Technical Accuracy then Communication", got.Strengths)
	}
	joined := strings.Join(got.Concerns, "|")
	for _, want := range []string{"Problem-Solving scored only 40", "Teamwork was not assessed", "steer the grading"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("concerns = %v, want one containing %q", got.Concerns, want)
		}
	}
	if strings.Contains(joined, "Unweighted extra") {
		t.Fatalf("concerns = %v, an unweighted unassessed metric is not a concern", got.Concerns)
	}
	if _, err := ValidateExplanation(got); err != nil {
		t.Fatalf("the score explanation breaks its own limits: %v", err)
	}
}
