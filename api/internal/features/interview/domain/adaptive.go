package domain

import (
	"bytes"
	"encoding/binary"
	"hash/fnv"
	"math/rand/v2"
	"slices"

	"github.com/google/uuid"
)

// Adaptive core questions (KAN-394, spec/SPEC-KAN-394-adaptive-questions.md on top of
// spec/SPEC-KAN-391-interview-policy.md). The plan and the number of core questions stay as the sampler made
// them; from position 2 each position may be filled by an easier or harder variant of its planned question.
// Everything here is pure: no I/O, no clock, and the only randomness is a seed derived from the session.

// Step is the difficulty step of a core question, the same three values as core_questions.difficulty.
type Step string

const (
	StepEasy   Step = "easy"
	StepMedium Step = "medium"
	StepHard   Step = "hard"
)

// ParseStep reads a stored difficulty. A question without one, or with an unknown one, counts as medium.
func ParseStep(text string) Step {
	switch s := Step(text); s {
	case StepEasy, StepMedium, StepHard:
		return s
	}
	return StepMedium
}

// Easier is one step down, never past easy.
func (s Step) Easier() Step {
	if s == StepHard {
		return StepMedium
	}
	return StepEasy
}

// Harder is one step up, never past hard.
func (s Step) Harder() Step {
	if s == StepEasy {
		return StepMedium
	}
	return StepHard
}

// ChoiceReason says why a position was filled the way it was. It is audit data and is never shown.
type ChoiceReason string

const (
	ReasonHarder    ChoiceReason = "harder"
	ReasonEasier    ChoiceReason = "easier"
	ReasonHold      ChoiceReason = "hold"
	ReasonNoVariant ChoiceReason = "no_variant"
	ReasonNoLabel   ChoiceReason = "no_label"
)

// NextStep is the policy table: the step for the next question given the current step, the signal of the core
// question that just ended (last) and of the one before it (previous). Weak or off focus is one step easier
// at once; strong on both of the last two questions is one step harder; anything else, including no signal,
// leaves the step. It never leaves easy..hard.
func NextStep(current Step, last, previous Signal) Step {
	switch {
	case last.Poor():
		return current.Easier()
	case last == SignalStrong && previous == SignalStrong:
		return current.Harder()
	}
	return current
}

// VariantCandidate is one core question of the session's Job Description as the choice sees it.
type VariantCandidate struct {
	ID uuid.UUID
	// Step is the question's difficulty.
	Step Step
	// MetricIDs are the distinct metrics its rubric has criteria for.
	MetricIDs []uuid.UUID
	// RoadmapItemID is the Roadmap topic the question belongs to; nil when it has none.
	RoadmapItemID *uuid.UUID
}

// ChoiceInput is everything ChooseQuestion needs for one position.
type ChoiceInput struct {
	// Planned is the question the sampler planned for the position.
	Planned VariantCandidate
	// Current is the step after the previous position's decision.
	Current Step
	// Last and Previous are the signals of the two most recent core questions that ended (SignalNone if none).
	Last, Previous Signal
	// Excluded holds every question already asked and every question planned for a later position.
	Excluded map[uuid.UUID]bool
	// Bank is every core question of the session's Job Description.
	Bank []VariantCandidate
	// SameRoadmapItem restricts variants to the planned question's Roadmap item (practice).
	SameRoadmapItem bool
	// Seed makes the pick among several variants repeatable; see ChoiceSeed.
	Seed uint64
}

// QuestionChoice is the decision for one position: the question to ask, the step now in force and the reason.
type QuestionChoice struct {
	QuestionID uuid.UUID
	Step       Step
	Reason     ChoiceReason
}

// ChooseQuestion decides the question for one position. The planned question is asked when it already has the
// new step; otherwise a variant is picked: a question of the same bank with a criterion for every metric of
// the planned one (more is fine), the new step, not excluded and, in practice, of the same Roadmap item. When
// several qualify the seed picks one; when none does the planned question is asked and the step still moves.
// The reason is no_variant when a variant was needed and none exists, else no_label when the previous question
// had no signal, else harder or easier when the step moved, else hold.
func ChooseQuestion(in ChoiceInput) QuestionChoice {
	step := NextStep(in.Current, in.Last, in.Previous)
	choice := QuestionChoice{QuestionID: in.Planned.ID, Step: step}
	if in.Planned.Step != step {
		variants := variantsFor(in, step)
		if len(variants) == 0 {
			choice.Reason = ReasonNoVariant
			return choice
		}
		choice.QuestionID = variants[rand.New(rand.NewPCG(in.Seed, in.Seed^0x9e3779b97f4a7c15)).IntN(len(variants))].ID
	}
	switch {
	case in.Last == SignalNone:
		choice.Reason = ReasonNoLabel
	case step.rank() > in.Current.rank():
		choice.Reason = ReasonHarder
	case step.rank() < in.Current.rank():
		choice.Reason = ReasonEasier
	default:
		choice.Reason = ReasonHold
	}
	return choice
}

func (s Step) rank() int {
	switch s {
	case StepEasy:
		return 0
	case StepHard:
		return 2
	}
	return 1
}

// variantsFor lists the qualifying variants in id order, so the pick depends on the seed and not on the order
// the bank was read in.
func variantsFor(in ChoiceInput, step Step) []VariantCandidate {
	var out []VariantCandidate
	for _, q := range in.Bank {
		if q.ID == in.Planned.ID || q.Step != step || in.Excluded[q.ID] {
			continue
		}
		if in.SameRoadmapItem && !sameItem(q.RoadmapItemID, in.Planned.RoadmapItemID) {
			continue
		}
		if !coversAll(q.MetricIDs, in.Planned.MetricIDs) {
			continue
		}
		out = append(out, q)
	}
	slices.SortFunc(out, func(a, b VariantCandidate) int { return bytes.Compare(a.ID[:], b.ID[:]) })
	return out
}

func sameItem(a, b *uuid.UUID) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func coversAll(have, need []uuid.UUID) bool {
	for _, m := range need {
		if !slices.Contains(have, m) {
			return false
		}
	}
	return true
}

// ChoiceSeed derives the seed of the pick for one position from the interview id and the position alone, so a
// reconnect or a retry of the same decision makes the same pick.
func ChoiceSeed(interviewID uuid.UUID, position int32) uint64 {
	h := fnv.New64a()
	h.Write(interviewID[:])
	_ = binary.Write(h, binary.BigEndian, position)
	return h.Sum64()
}
