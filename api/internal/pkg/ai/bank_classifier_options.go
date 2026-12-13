package ai

import (
	"context"
	"fmt"
	"strings"
)

// ClassifyChoice is one value the recruiter's account allows for a classified field.
type ClassifyChoice struct {
	Key         string
	Name        string
	Description string
}

// ClassifyOptions are the account's own difficulty levels and question types. When present the classifier may
// only answer with these keys, so a level the recruiter added is a level the AI can assign. Empty means the
// built-in values.
type ClassifyOptions struct {
	Difficulties  []ClassifyChoice
	QuestionTypes []ClassifyChoice
}

type classifyOptionsKey struct{}

// WithClassifyOptions carries the account's allowed values to the classifier without changing its signature.
func WithClassifyOptions(ctx context.Context, o ClassifyOptions) context.Context {
	return context.WithValue(ctx, classifyOptionsKey{}, o)
}

func classifyOptionsFrom(ctx context.Context) ClassifyOptions {
	o, _ := ctx.Value(classifyOptionsKey{}).(ClassifyOptions)
	return o
}

func (o ClassifyOptions) allows(list []ClassifyChoice, key string) bool {
	if len(list) == 0 {
		return true
	}
	for _, c := range list {
		if c.Key == key {
			return true
		}
	}
	return false
}

// prompt is appended to the user message; it overrides the built-in value lists of the system prompt.
func (o ClassifyOptions) prompt() string {
	var b strings.Builder
	write := func(title string, list []ClassifyChoice) {
		if len(list) == 0 {
			return
		}
		fmt.Fprintf(&b, "\n%s (key | name | meaning). Use ONLY these keys for this recruiter, in place of the built-in values:\n", title)
		for _, c := range list {
			fmt.Fprintf(&b, "- %s | %s | %s\n", c.Key, c.Name, strings.TrimSpace(c.Description))
		}
	}
	write("ALLOWED DIFFICULTY VALUES", o.Difficulties)
	write("ALLOWED QUESTION TYPE VALUES", o.QuestionTypes)
	return b.String()
}
