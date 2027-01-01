// Package scope keeps questions and requirements to software engineering work, the only roles RoleCue serves.
package scope

import (
	"context"
	"slices"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// Checker returns the indexes of the texts that do not belong in a software engineering interview. It never
// fails: when the AI is off or down it returns nothing, so saving is not held up (the Admin review of a
// posting stays behind it).
type Checker interface {
	OutOfScope(ctx context.Context, texts []string) []int
}

// Refuse returns a validation error naming field(i) for every text that is out of scope, or nil.
func Refuse(ctx context.Context, c Checker, texts []string, field func(int) string) error {
	if c == nil || len(texts) == 0 {
		return nil
	}
	var issues []apperror.FieldIssue
	for _, i := range c.OutOfScope(ctx, texts) {
		issues = append(issues, apperror.Field(field(i), apperror.ReasonOutOfScope))
	}
	if len(issues) == 0 {
		return nil
	}
	slices.SortFunc(issues, func(a, b apperror.FieldIssue) int { return slices.Compare([]byte(a.Field), []byte(b.Field)) })
	return apperror.Invalid("only software engineering questions and requirements are accepted", issues...)
}

// Field is the field name for a single value.
func Field(name string) func(int) string { return func(int) string { return name } }
