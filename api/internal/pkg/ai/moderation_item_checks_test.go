package ai

import (
	"testing"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
)

func itemPosting() domain.ReviewPosting {
	p := samplePosting()
	p.Requirements = []domain.Requirement{{Name: "Go"}}
	p.RefinementNote = "asdf qwer"
	for i := range p.Questions {
		p.Questions[i].ID = uuid.New()
	}
	return p
}

func TestItemBatches(t *testing.T) {
	p := itemPosting()
	for len(p.Questions) < 30 {
		p.Questions = append(p.Questions, p.Questions[0])
	}
	batches := itemBatches(p)
	if len(batches) != 2 || !batches[0].wantsMissing || batches[1].wantsMissing {
		t.Fatalf("batches = %d", len(batches))
	}
	// R1, N, 25 questions with their answers; then the remaining 5.
	if len(batches[0].items) != 52 || len(batches[1].items) != 10 || batches[1].items[0].id != "Q26" {
		t.Fatalf("items = %d and %d", len(batches[0].items), len(batches[1].items))
	}
}

func TestParseItemReplyKeepsOnlyWhatCanBeVerified(t *testing.T) {
	p := itemPosting()
	b := itemBatches(p)[0]
	reply := `{"items":[
		{"id":"R1","verdict":"supported","reason":"ignored"},
		{"id":"N","verdict":"unclear","quote":"asdf","reason":"Random characters."},
		{"id":"Q1","verdict":"contradicts_jd","quote":"database index","jd_quote":"invented words","reason":"x"},
		{"id":"A1","verdict":"breaks_policy","rule_id":"jp-10","quote":"not in the answer","reason":"x"},
		{"id":"Q2","verdict":"approve"}
	],"missing_requirements":["PostgreSQL queries","PostgreSQL queries",""]}`
	checks, missing, err := parseItemReply(reply, b, textOf(p.RawText))
	if err != nil {
		t.Fatal(err)
	}
	byKey := map[string]domain.ItemCheck{}
	for i, check := range checks {
		byKey[b.items[i].id] = check
	}
	if c := byKey["R1"]; c.Verdict != domain.VerdictSupported || c.Reason != "" {
		t.Errorf("R1 = %+v", c)
	}
	if c := byKey["N"]; c.Verdict != domain.VerdictUnclear || c.Quote != "asdf" {
		t.Errorf("N = %+v", c)
	}
	if c := byKey["Q1"]; c.Quote != "database index" || c.JDQuote != "" || c.Number != 1 || c.QuestionID == nil {
		t.Errorf("Q1 = %+v", c)
	}
	if c := byKey["A1"]; c.RuleID != "JP-10" || c.Quote != "" {
		t.Errorf("A1 = %+v", c)
	}
	// An unknown verdict and an unanswered item are unchecked, never a pass.
	if byKey["Q2"].Verdict != domain.VerdictUnchecked || byKey["A2"].Verdict != domain.VerdictUnchecked {
		t.Errorf("Q2 = %+v, A2 = %+v", byKey["Q2"], byKey["A2"])
	}
	if len(missing) != 1 {
		t.Errorf("missing = %v", missing)
	}
}

func TestWithItemsOnlyMakesTheRecommendationMoreCareful(t *testing.T) {
	approve := domain.AIReviewSummary{Recommendation: domain.RecommendApprove}
	supported := []domain.ItemCheck{{Verdict: domain.VerdictSupported}}
	if got := withItems(approve, supported, nil).Recommendation; got != domain.RecommendApprove {
		t.Errorf("all supported = %s", got)
	}
	if got := withItems(approve, supported, []string{"SQL"}).Recommendation; got != domain.RecommendReview {
		t.Errorf("missing requirement = %s", got)
	}
	unverified := []domain.ItemCheck{{Verdict: domain.VerdictBreaksPolicy, RuleID: "JP-10"}}
	if got := withItems(approve, unverified, nil).Recommendation; got != domain.RecommendReview {
		t.Errorf("breach without a quote = %s", got)
	}
	verified := []domain.ItemCheck{{Verdict: domain.VerdictBreaksPolicy, RuleID: "JP-10", Quote: "call me"}}
	if got := withItems(approve, verified, nil).Recommendation; got != domain.RecommendReject {
		t.Errorf("verified breach = %s", got)
	}
	reject := domain.AIReviewSummary{Recommendation: domain.RecommendReject}
	if got := withItems(reject, supported, nil).Recommendation; got != domain.RecommendReject {
		t.Errorf("rejection kept = %s", got)
	}
}
