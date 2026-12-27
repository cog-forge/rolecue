package domain

import (
	"testing"

	"github.com/google/uuid"
)

func topicsOf(n int) []RoadmapTopic {
	out := make([]RoadmapTopic, n)
	for i := range out {
		out[i] = RoadmapTopic{ID: uuid.New(), Title: string(rune('A' + i))}
	}
	return out
}

func sum(topics []RoadmapTopic) int {
	total := 0
	for _, topic := range topics {
		total += topic.Quota
	}
	return total
}

func TestPracticeBankSizeNeverFallsBelowTheDistributionRule(t *testing.T) {
	cases := []struct{ configured, topics, want int }{{50, 8, 50}, {20, 4, 20}, {20, 5, 25}, {50, 12, 60}, {0, 4, 20}, {50, 0, 50}}
	for _, c := range cases {
		if got := PracticeBankSize(c.configured, c.topics, MinQuestionsPerTopic); got != c.want {
			t.Errorf("PracticeBankSize(%d, %d) = %d, want %d", c.configured, c.topics, got, c.want)
		}
	}
}

func TestPracticeBankSizeFollowsAHigherPerTopicMinimum(t *testing.T) {
	if got := PracticeBankSize(20, 4, 8); got != 32 {
		t.Errorf("a minimum of 8 over 4 topics needs 32 questions, got %d", got)
	}
}

func TestGenerationInputPerTopicMinimumDefaultsToTheProductRule(t *testing.T) {
	if got := (GenerationInput{}).MinPerTopicOrDefault(); got != MinQuestionsPerTopic {
		t.Errorf("default = %d", got)
	}
	if got := (GenerationInput{MinPerTopic: 7}).MinPerTopicOrDefault(); got != 7 {
		t.Errorf("stamped = %d", got)
	}
}

func TestBalancedQuotasSumToSizeAndFavourEarlierTopics(t *testing.T) {
	quotas := BalancedQuotas(topicsOf(4), 22)
	want := []int{6, 6, 5, 5}
	for i, topic := range quotas {
		if topic.Quota != want[i] {
			t.Fatalf("quota %d = %d, want %d (%v)", i, topic.Quota, want[i], quotas)
		}
	}
	if sum(quotas) != 22 {
		t.Fatal("quotas must sum to the bank size")
	}
	if len(BalancedQuotas(nil, 10)) != 0 {
		t.Fatal("no topics, no quotas")
	}
}

func TestBatchQuotasAskForWholeTopics(t *testing.T) {
	// The bank of a six-topic Roadmap: each batch owes one topic, never a slice of all six.
	topics := BalancedQuotas(topicsOf(6), 50)
	have := map[uuid.UUID]int{}
	for i, topic := range topics {
		batch := BatchQuotas(topics, have, 10)
		if len(batch) != 1 || batch[0].ID != topic.ID || batch[0].Quota != topic.Quota {
			t.Fatalf("batch %d = %+v, want the whole of topic %d", i, batch, i)
		}
		have[topic.ID] = topic.Quota
	}
	// Leftovers of several topics share one batch.
	have[topics[1].ID]--
	have[topics[4].ID] -= 2
	if batch := BatchQuotas(topics, have, 10); len(batch) != 2 || sum(batch) != 3 {
		t.Fatalf("refill = %+v, want the three missing questions together", batch)
	}
	// A topic larger than a batch is split.
	if batch := BatchQuotas(BalancedQuotas(topicsOf(1), 25), nil, 10); len(batch) != 1 || sum(batch) != 10 {
		t.Fatalf("batch = %+v, want ten questions of the one topic", batch)
	}
}

func TestBatchQuotasSkipFullTopics(t *testing.T) {
	topics := BalancedQuotas(topicsOf(3), 15) // 5 each
	batch := BatchQuotas(topics, map[uuid.UUID]int{topics[0].ID: 5, topics[1].ID: 2}, 10)
	if len(batch) != 2 || sum(batch) != 8 || batch[0].ID != topics[2].ID {
		t.Fatalf("batch = %+v, want topic 2 whole, then what topic 1 misses", batch)
	}
	rest := BatchQuotas(topics, map[uuid.UUID]int{topics[0].ID: 5, topics[1].ID: 5, topics[2].ID: 4}, 10)
	if sum(rest) != 1 || len(rest) != 1 || rest[0].ID != topics[2].ID {
		t.Fatalf("last batch = %+v, want one question for the last topic", rest)
	}
}

func TestBatchQuotasOfAFullBankIsEmpty(t *testing.T) {
	topics := BalancedQuotas(topicsOf(2), 10)
	if got := BatchQuotas(topics, map[uuid.UUID]int{topics[0].ID: 5, topics[1].ID: 5}, 10); len(got) != 0 {
		t.Fatalf("batch = %+v, want none", got)
	}
}

func TestCountByTopicIgnoresUnmappedQuestions(t *testing.T) {
	id := uuid.New()
	counts := CountByTopic([]GeneratedQuestion{{TopicID: &id}, {TopicID: &id}, {}})
	if len(counts) != 1 || counts[id] != 2 {
		t.Fatalf("counts = %v", counts)
	}
}
