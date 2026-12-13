package domain

import (
	"slices"
	"testing"

	"github.com/google/uuid"
)

func TestParseStepAndMoves(t *testing.T) {
	for text, want := range map[string]Step{
		"easy": StepEasy, "medium": StepMedium, "hard": StepHard, "": StepMedium, "HARD": StepMedium, "x": StepMedium,
	} {
		if got := ParseStep(text); got != want {
			t.Errorf("ParseStep(%q) = %q, want %q", text, got, want)
		}
	}
	moves := []struct {
		from           Step
		easier, harder Step
	}{
		{StepEasy, StepEasy, StepMedium},
		{StepMedium, StepEasy, StepHard},
		{StepHard, StepMedium, StepHard},
	}
	for _, m := range moves {
		if got := m.from.Easier(); got != m.easier {
			t.Errorf("%q.Easier() = %q, want %q", m.from, got, m.easier)
		}
		if got := m.from.Harder(); got != m.harder {
			t.Errorf("%q.Harder() = %q, want %q", m.from, got, m.harder)
		}
	}
}

func TestNextStep(t *testing.T) {
	cases := []struct {
		name           string
		current        Step
		last, previous Signal
		want           Step
	}{
		{"weak lowers at once", StepMedium, SignalWeak, SignalNone, StepEasy},
		{"off focus lowers at once", StepHard, SignalOffFocus, SignalStrong, StepMedium},
		{"one strong holds", StepMedium, SignalStrong, SignalNone, StepMedium},
		{"one strong after adequate holds", StepMedium, SignalStrong, SignalAdequate, StepMedium},
		{"two strong raise", StepMedium, SignalStrong, SignalStrong, StepHard},
		{"strong then weak lowers", StepMedium, SignalWeak, SignalStrong, StepEasy},
		{"adequate holds", StepEasy, SignalAdequate, SignalStrong, StepEasy},
		{"no signal holds", StepHard, SignalNone, SignalStrong, StepHard},
		{"no signal after weak holds", StepEasy, SignalNone, SignalWeak, StepEasy},
		{"clamped at easy", StepEasy, SignalWeak, SignalWeak, StepEasy},
		{"clamped at hard", StepHard, SignalStrong, SignalStrong, StepHard},
	}
	for _, c := range cases {
		if got := NextStep(c.current, c.last, c.previous); got != c.want {
			t.Errorf("%s: NextStep(%q, %q, %q) = %q, want %q", c.name, c.current, c.last, c.previous, got, c.want)
		}
	}
}

func candidate(step Step, metrics ...uuid.UUID) VariantCandidate {
	return VariantCandidate{ID: uuid.New(), Step: step, MetricIDs: metrics}
}

func TestChooseQuestion(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	item1, item2 := uuid.New(), uuid.New()

	t.Run("planned already at the step is asked", func(t *testing.T) {
		planned := candidate(StepMedium, a)
		got := ChooseQuestion(ChoiceInput{Planned: planned, Current: StepMedium, Last: SignalAdequate, Previous: SignalAdequate})
		if got.QuestionID != planned.ID || got.Step != StepMedium || got.Reason != ReasonHold {
			t.Errorf("got %+v", got)
		}
	})
	t.Run("reason follows the step movement when the planned question fits", func(t *testing.T) {
		planned := candidate(StepEasy, a)
		got := ChooseQuestion(ChoiceInput{Planned: planned, Current: StepMedium, Last: SignalWeak})
		if got.QuestionID != planned.ID || got.Step != StepEasy || got.Reason != ReasonEasier {
			t.Errorf("got %+v", got)
		}
		planned = candidate(StepHard, a)
		got = ChooseQuestion(ChoiceInput{Planned: planned, Current: StepMedium, Last: SignalStrong, Previous: SignalStrong})
		if got.QuestionID != planned.ID || got.Step != StepHard || got.Reason != ReasonHarder {
			t.Errorf("got %+v", got)
		}
	})
	t.Run("a variant needs every planned metric, extra metrics are fine", func(t *testing.T) {
		planned := candidate(StepMedium, a, b)
		missing := candidate(StepEasy, a)
		exact := candidate(StepEasy, a, b)
		wider := candidate(StepEasy, a, b, uuid.New())
		got := ChooseQuestion(ChoiceInput{
			Planned: planned, Current: StepMedium, Last: SignalWeak, Bank: []VariantCandidate{missing, exact, wider}, Seed: 1,
		})
		if got.QuestionID != exact.ID && got.QuestionID != wider.ID {
			t.Errorf("picked %v, want a variant that covers a and b", got.QuestionID)
		}
		if got.Step != StepEasy || got.Reason != ReasonEasier {
			t.Errorf("got %+v", got)
		}
	})
	t.Run("the variant has the target step", func(t *testing.T) {
		planned := candidate(StepMedium, a)
		wrongStep := candidate(StepHard, a)
		right := candidate(StepEasy, a)
		got := ChooseQuestion(ChoiceInput{Planned: planned, Current: StepMedium, Last: SignalWeak, Bank: []VariantCandidate{wrongStep, right}})
		if got.QuestionID != right.ID {
			t.Errorf("picked %v, want the easy variant", got.QuestionID)
		}
	})
	t.Run("asked and later planned questions are never taken", func(t *testing.T) {
		planned := candidate(StepMedium, a)
		asked := candidate(StepHard, a)
		later := candidate(StepHard, a)
		got := ChooseQuestion(ChoiceInput{
			Planned: planned, Current: StepMedium, Last: SignalStrong, Previous: SignalStrong,
			Bank:     []VariantCandidate{asked, later},
			Excluded: map[uuid.UUID]bool{asked.ID: true, later.ID: true},
		})
		if got.QuestionID != planned.ID || got.Reason != ReasonNoVariant || got.Step != StepHard {
			t.Errorf("got %+v, want the planned question, no_variant, hard", got)
		}
	})
	t.Run("practice keeps the Roadmap item", func(t *testing.T) {
		planned := VariantCandidate{ID: uuid.New(), Step: StepMedium, MetricIDs: []uuid.UUID{a}, RoadmapItemID: &item1}
		other := VariantCandidate{ID: uuid.New(), Step: StepEasy, MetricIDs: []uuid.UUID{a}, RoadmapItemID: &item2}
		same := VariantCandidate{ID: uuid.New(), Step: StepEasy, MetricIDs: []uuid.UUID{a}, RoadmapItemID: &item1}
		in := ChoiceInput{Planned: planned, Current: StepMedium, Last: SignalWeak, Bank: []VariantCandidate{other, same}, SameRoadmapItem: true}
		if got := ChooseQuestion(in); got.QuestionID != same.ID {
			t.Errorf("picked %v, want the variant of the same item", got.QuestionID)
		}
		in.Bank = []VariantCandidate{other}
		if got := ChooseQuestion(in); got.QuestionID != planned.ID || got.Reason != ReasonNoVariant {
			t.Errorf("got %+v, want the planned question, no_variant", got)
		}
		in.SameRoadmapItem = false
		if got := ChooseQuestion(in); got.QuestionID != other.ID {
			t.Errorf("without the rule the other item may be picked, got %v", got.QuestionID)
		}
	})
	t.Run("no signal keeps the step and says so", func(t *testing.T) {
		planned := candidate(StepMedium, a)
		got := ChooseQuestion(ChoiceInput{Planned: planned, Current: StepMedium, Last: SignalNone})
		if got.QuestionID != planned.ID || got.Step != StepMedium || got.Reason != ReasonNoLabel {
			t.Errorf("got %+v", got)
		}
		variant := candidate(StepEasy, a)
		got = ChooseQuestion(ChoiceInput{Planned: planned, Current: StepEasy, Last: SignalNone, Bank: []VariantCandidate{variant}})
		if got.QuestionID != variant.ID || got.Step != StepEasy || got.Reason != ReasonNoLabel {
			t.Errorf("got %+v, want the easy variant with no_label", got)
		}
	})
	t.Run("no variant outranks no label", func(t *testing.T) {
		planned := candidate(StepMedium, a)
		got := ChooseQuestion(ChoiceInput{Planned: planned, Current: StepEasy, Last: SignalNone})
		if got.QuestionID != planned.ID || got.Reason != ReasonNoVariant || got.Step != StepEasy {
			t.Errorf("got %+v", got)
		}
	})
	t.Run("the same seed picks the same variant and every variant can be reached", func(t *testing.T) {
		planned := candidate(StepMedium, a)
		bank := []VariantCandidate{candidate(StepEasy, a), candidate(StepEasy, a), candidate(StepEasy, a)}
		reached := map[uuid.UUID]bool{}
		for seed := range uint64(60) {
			in := ChoiceInput{Planned: planned, Current: StepMedium, Last: SignalWeak, Bank: bank, Seed: seed}
			first, second := ChooseQuestion(in), ChooseQuestion(in)
			if first != second {
				t.Fatalf("seed %d is not stable: %+v then %+v", seed, first, second)
			}
			reached[first.QuestionID] = true
		}
		if len(reached) != len(bank) {
			t.Errorf("reached %d of %d variants", len(reached), len(bank))
		}
	})
	t.Run("the pick does not depend on the bank order", func(t *testing.T) {
		planned := candidate(StepMedium, a)
		bank := []VariantCandidate{candidate(StepEasy, a), candidate(StepEasy, a), candidate(StepEasy, a)}
		reversed := slices.Clone(bank)
		slices.Reverse(reversed)
		for seed := range uint64(20) {
			one := ChooseQuestion(ChoiceInput{Planned: planned, Current: StepMedium, Last: SignalWeak, Bank: bank, Seed: seed})
			two := ChooseQuestion(ChoiceInput{Planned: planned, Current: StepMedium, Last: SignalWeak, Bank: reversed, Seed: seed})
			if one != two {
				t.Fatalf("seed %d: %+v vs %+v", seed, one, two)
			}
		}
	})
}

func TestChoiceSeed(t *testing.T) {
	id := uuid.New()
	first, again := ChoiceSeed(id, 2), ChoiceSeed(id, 2)
	if first != again {
		t.Error("the seed is not stable")
	}
	if ChoiceSeed(id, 2) == ChoiceSeed(id, 3) {
		t.Error("two positions share a seed")
	}
	if ChoiceSeed(id, 2) == ChoiceSeed(uuid.New(), 2) {
		t.Error("two sessions share a seed")
	}
}

// TestPolicyScenarios replays the scenarios of spec/SPEC-KAN-391-interview-policy.md over a small bank: four
// planned medium questions, each with an easy and a hard variant, one metric per planned question.
func TestPolicyScenarios(t *testing.T) {
	const none = SignalNone
	cases := []struct {
		name    string
		signals []Signal // the signal of each question that ended, in order
		noHard  int      // 1-based position whose planned question has no hard variant, 0 for none
		want    []Step   // difficulty each question was asked at, one per question asked
	}{
		{"1 three weak", []Signal{SignalWeak, SignalWeak, SignalWeak}, 0, []Step{StepMedium, StepEasy, StepEasy}},
		{"2 weak then strong twice", []Signal{SignalWeak, SignalStrong, SignalStrong, none}, 0, []Step{StepMedium, StepEasy, StepEasy, StepMedium}},
		{"3 four strong", []Signal{SignalStrong, SignalStrong, SignalStrong, SignalStrong}, 0, []Step{StepMedium, StepMedium, StepHard, StepHard}},
		{"4 time runs out in Q3", []Signal{SignalAdequate, SignalWeak}, 0, []Step{StepMedium, StepMedium, StepEasy}},
		{"5 a missing signal does not reset the step", []Signal{SignalWeak, none, SignalWeak, SignalWeak}, 0, []Step{StepMedium, StepEasy, StepEasy, StepEasy}},
		{"6 three skips", []Signal{SignalWeak, SignalWeak, SignalWeak}, 0, []Step{StepMedium, StepEasy, StepEasy}},
		{"7 off focus then weak", []Signal{SignalOffFocus, SignalWeak, SignalWeak}, 0, []Step{StepMedium, StepEasy, StepEasy}},
		{"8 no hard variant for Q3", []Signal{SignalStrong, SignalStrong}, 3, []Step{StepMedium, StepMedium, StepMedium}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			const positions = 4
			metrics := make([]uuid.UUID, positions)
			planned := make([]VariantCandidate, positions)
			var bank []VariantCandidate
			for i := range planned {
				metrics[i] = uuid.New()
				planned[i] = candidate(StepMedium, metrics[i])
				bank = append(bank, planned[i], candidate(StepEasy, metrics[i]))
				if c.noHard != i+1 {
					bank = append(bank, candidate(StepHard, metrics[i]))
				}
			}
			stepOf := map[uuid.UUID]Step{}
			for _, q := range bank {
				stepOf[q.ID] = q.Step
			}
			asked := []uuid.UUID{planned[0].ID}
			current := planned[0].Step
			got := []Step{stepOf[asked[0]]}
			for k := 1; k < len(c.want); k++ {
				excluded := map[uuid.UUID]bool{}
				for _, id := range asked {
					excluded[id] = true
				}
				for _, later := range planned[k+1:] {
					excluded[later.ID] = true
				}
				var previous Signal
				if k >= 2 {
					previous = c.signals[k-2]
				}
				choice := ChooseQuestion(ChoiceInput{
					Planned: planned[k], Current: current, Last: c.signals[k-1], Previous: previous,
					Excluded: excluded, Bank: bank, Seed: ChoiceSeed(uuid.Nil, int32(k+1)),
				})
				current = choice.Step
				asked = append(asked, choice.QuestionID)
				got = append(got, stepOf[choice.QuestionID])
			}
			if !slices.Equal(got, c.want) {
				t.Errorf("asked at %v, want %v", got, c.want)
			}
		})
	}
}
