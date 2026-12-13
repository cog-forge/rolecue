package service

import (
	"sort"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
)

// Personal classification: the recruiter's own bank is the knowledge base. Neighbours are their most similar
// questions that already carry a topic; the vote below turns them into a suggestion without any AI call, and the
// same neighbours are given to the AI as examples so it follows the recruiter's conventions.
const (
	// minNeighbourSimilarity drops neighbours that only share a few common words.
	minNeighbourSimilarity = 0.15
	// agreeShare is the share of weighted votes a value needs to be suggested.
	agreeShare = 0.6
	// strongTotalWeight is the summed similarity needed before the suggestion may override the AI.
	strongTotalWeight = 0.5
	maxSuggestedTags  = 4
)

// PersonalSuggestion is what the recruiter's own bank suggests for one question. A field left nil/empty means the
// neighbours did not agree on it.
type PersonalSuggestion struct {
	Topic        *domain.Neighbour // any neighbour of the winning topic (carries id, name, path)
	QuestionType *string
	Difficulty   *string
	Tags         []string
	Count        int  // neighbours used
	Strong       bool // enough, similar enough neighbours to override the AI
}

func voteString(neighbours []domain.Neighbour, pick func(domain.Neighbour) string) (string, float64, bool) {
	weights := map[string]float64{}
	total := 0.0
	for _, n := range neighbours {
		v := pick(n)
		if v == "" {
			continue
		}
		weights[v] += n.Similarity
		total += n.Similarity
	}
	if total == 0 {
		return "", 0, false
	}
	best, bestW := "", 0.0
	for v, w := range weights { // ties break alphabetically so results are stable
		if w > bestW || (w == bestW && v < best) {
			best, bestW = v, w
		}
	}
	return best, total, bestW/total >= agreeShare
}

// SuggestFromNeighbours builds a suggestion from similarity-weighted votes of the recruiter's own questions.
func SuggestFromNeighbours(all []domain.Neighbour) PersonalSuggestion {
	var ns []domain.Neighbour
	for _, n := range all {
		if n.Similarity >= minNeighbourSimilarity {
			ns = append(ns, n)
		}
	}
	var s PersonalSuggestion
	if len(ns) == 0 {
		return s
	}
	s.Count = len(ns)

	if topic, total, ok := voteString(ns, func(n domain.Neighbour) string { return n.TopicID.String() }); ok {
		for i := range ns {
			if ns[i].TopicID.String() == topic {
				n := ns[i]
				s.Topic = &n
				break
			}
		}
		s.Strong = total >= strongTotalWeight
	}
	if v, _, ok := voteString(ns, func(n domain.Neighbour) string {
		if n.QuestionType == nil {
			return ""
		}
		return *n.QuestionType
	}); ok {
		s.QuestionType = &v
	}
	if v, _, ok := voteString(ns, func(n domain.Neighbour) string {
		if n.Difficulty == nil {
			return ""
		}
		return *n.Difficulty
	}); ok {
		s.Difficulty = &v
	}

	// Tags: the recruiter's own vocabulary. A tag is suggested when two neighbours use it, or when the closest
	// neighbour is a near match (>= 0.5).
	count := map[string]int{}
	weight := map[string]float64{}
	for _, n := range ns {
		for _, t := range n.Tags {
			count[t]++
			weight[t] += n.Similarity
		}
	}
	closest := ns[0]
	for _, n := range ns {
		if n.Similarity > closest.Similarity {
			closest = n
		}
	}
	for t, c := range count {
		if c >= 2 || (closest.Similarity >= 0.5 && contains(closest.Tags, t)) {
			s.Tags = append(s.Tags, t)
		}
	}
	sort.Slice(s.Tags, func(i, j int) bool {
		if weight[s.Tags[i]] != weight[s.Tags[j]] {
			return weight[s.Tags[i]] > weight[s.Tags[j]]
		}
		return s.Tags[i] < s.Tags[j]
	})
	if len(s.Tags) > maxSuggestedTags {
		s.Tags = s.Tags[:maxSuggestedTags]
	}
	return s
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}
