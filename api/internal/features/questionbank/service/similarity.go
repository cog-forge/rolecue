package service

import (
	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
)

// duplicateThreshold is the input's threshold, or the default when unset.
func duplicateThreshold(in domain.GenerationInput) float64 {
	if in.DuplicateThreshold <= 0 {
		return domain.DefaultDuplicateThreshold
	}
	return in.DuplicateThreshold
}
