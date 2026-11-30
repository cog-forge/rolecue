package domain

import "context"

// PreparationPhase is a milestone reported as its work starts.
type PreparationPhase string

const (
	PreparingTopics    PreparationPhase = "topics"
	PreparingQuestions PreparationPhase = "questions"
	PublishingRoadmap  PreparationPhase = "publishing"
)

type preparationProgressKey struct{}

// WithPreparationProgress attaches an optional progress observer to this request.
func WithPreparationProgress(ctx context.Context, observe func(PreparationPhase)) context.Context {
	return context.WithValue(ctx, preparationProgressKey{}, observe)
}

func ReportPreparationProgress(ctx context.Context, phase PreparationPhase) {
	if observe, ok := ctx.Value(preparationProgressKey{}).(func(PreparationPhase)); ok && observe != nil {
		observe(phase)
	}
}
