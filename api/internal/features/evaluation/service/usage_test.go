package service

import (
	"context"
	"sync"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage/aiusagetest"
)

type labelledGrader struct {
	Grader
	mu   *sync.Mutex
	seen *[]aiusage.Call
}

func (g labelledGrader) GradeQuestion(ctx context.Context, in domain.QuestionGradeInput) (domain.QuestionGrade, error) {
	call := aiusagetest.Labels(ctx)
	g.mu.Lock()
	*g.seen = append(*g.seen, call)
	g.mu.Unlock()
	return g.Grader.GradeQuestion(ctx, in)
}

func TestEvaluationCarriesTheInterviewID(t *testing.T) {
	var seen []aiusage.Call
	grader := labelledGrader{pointsGrader(workedExamplePoints()), &sync.Mutex{}, &seen}
	if err := newScoringForTest(t, workedExampleRepository(), grader).Evaluate(context.Background(), scoringInterviewID); err != nil {
		t.Fatal(err)
	}
	if len(seen) == 0 || seen[0].InterviewID != scoringInterviewID {
		t.Fatalf("%+v", seen)
	}
}
