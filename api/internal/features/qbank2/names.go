package qbank2

import (
	"strings"
	"unicode"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// builtinFieldNames are the names of the fields every bank has; a custom field with one of them cannot be told
// apart from it in the filter and on the question.
var builtinFieldNames = []string{"status", "labels", "difficulty", "question type", "seniority level", "topic",
	"scoring guide", "source", "created", "updated", "times imported", "answer time (s)"}

// requireReadable refuses a name without a letter or digit, such as ".." or "...".
func requireReadable(name, field string) error {
	if strings.IndexFunc(name, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }) < 0 {
		return refuse("the name must contain letters or digits", apperror.Field(field, apperror.ReasonInvalid))
	}
	return nil
}

// checkFieldName applies the rules of a custom field name. taken holds the names of the other fields in sight.
func checkFieldName(name string, taken []string) error {
	if err := requireReadable(name, "name"); err != nil {
		return err
	}
	for _, other := range append(taken, builtinFieldNames...) {
		if strings.EqualFold(strings.TrimSpace(other), name) {
			return refuse("a field with this name already exists", apperror.Field("name", apperror.ReasonDuplicate))
		}
	}
	return nil
}
