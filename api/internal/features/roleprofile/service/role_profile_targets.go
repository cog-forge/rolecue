package service

import (
	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// checkTargets keeps a target on the proficiency scale. A profile saved before the scale existed may hold
// other words; those are kept as long as the candidate does not change them.
func checkTargets(next, stored []domain.RoleRequirement) error {
	earlier := make(map[string]bool, len(stored))
	for _, item := range stored {
		earlier[item.Target] = true
	}
	for index := range next {
		if canonical, ok := domain.CanonicalTarget(next[index].Target); ok {
			next[index].Target = canonical
			continue
		}
		// Matched by the words alone, so renaming the requirement keeps them.
		if earlier[next[index].Target] {
			continue
		}
		return apperror.Invalid("Choose a target from the list.",
			apperror.Field("requirements.target", apperror.ReasonInvalid).At(index))
	}
	return nil
}
