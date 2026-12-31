package service

import (
	"cmp"
	"slices"
	"strings"

	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
)

// maxRelatedExisting bounds how many stored questions a top-up shows the model, so the prompt does not grow
// with the bank. The near-duplicate filter still compares against every stored question.
const maxRelatedExisting = 30

// planTopUp chooses what a posting top-up of size questions should be about: the requirements with the fewest
// stored questions (required ones first), and the stored questions about those requirements. A question is
// about a requirement when it uses at least half of the informative words of its name.
func planTopUp(requirements []domain.ConfirmedRequirement, existing []string, size int) (focus, related []string) {
	type need struct {
		name     string
		required bool
		about    []int
	}
	questions := make([]map[string]struct{}, len(existing))
	for i, content := range existing {
		questions[i] = questiontext.Tokens(content)
	}
	needs := make([]need, 0, len(requirements))
	for _, r := range requirements {
		tokens := questiontext.Tokens(r.Name)
		n := need{name: r.Name, required: strings.EqualFold(r.Type, "required")}
		for i, q := range questions {
			if len(tokens) > 0 && questiontext.SharedTokens(tokens, q) >= (len(tokens)+1)/2 {
				n.about = append(n.about, i)
			}
		}
		needs = append(needs, n)
	}
	slices.SortStableFunc(needs, func(a, b need) int {
		if c := cmp.Compare(len(a.about), len(b.about)); c != 0 {
			return c
		}
		if a.required == b.required {
			return 0
		}
		if a.required {
			return -1
		}
		return 1
	})
	picked := make(map[int]struct{})
	for _, n := range needs[:min(max(size, 0), len(needs))] {
		focus = append(focus, n.name)
		for _, i := range n.about {
			picked[i] = struct{}{}
		}
	}
	// Newest first when the cap cuts: the bank lists its questions oldest first.
	for i := len(existing) - 1; i >= 0 && len(related) < maxRelatedExisting; i-- {
		if _, ok := picked[i]; ok {
			related = append(related, existing[i])
		}
	}
	slices.Reverse(related)
	return focus, related
}
