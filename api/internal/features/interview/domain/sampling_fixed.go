package domain

import (
	"github.com/google/uuid"

	evaluationdomain "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
)

// FixedQuestions picks the core questions of a recruitment session from a bank larger than the posting's
// question target. Nothing is random: every Candidate of the posting is asked the same ones, the first in
// bank order that together cover the active metrics. When the target cannot cover them all, it grows just
// enough to do so, so a submitted posting can always be started.
func FixedQuestions(bank []SamplingQuestion, active []uuid.UUID, target int) ([]uuid.UUID, error) {
	if len(bank) == 0 {
		return nil, ErrQuestionBankNotReady
	}
	order := make([]int, len(bank))
	for i := range order {
		order[i] = i
	}
	for limit := max(1, min(target, len(bank))); limit <= len(bank); limit++ {
		coverage, err := evaluationdomain.AnalyzeCoverage(bank, active, limit, order)
		if err != nil {
			return nil, err
		}
		if coverage.Passes {
			return coverThenFill(bank, coverage.Cover, order, limit), nil
		}
	}
	return nil, ErrQuestionCoverageInsufficient
}
