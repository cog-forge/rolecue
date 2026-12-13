package service

import (
	"reflect"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/google/uuid"
)

// The comparability gate of KAN-394 (spec/SPEC-KAN-394-adaptive-questions.md): two Candidates for one posting can
// be asked different variants of a question, so the same answer quality has to give the same metric score
// whatever the variant's difficulty. These tests pin the part code can prove: the scoring path takes no
// difficulty as input, and equal quality scores equally. The grader's own behaviour is checked live (the
// ai_live comparability test).

// A variant of a question may have a rubric of another size, so "the same quality" is the same share of the
// points, not the same number of points.
func TestEqualAnswerQualityScoresTheSameOnEveryVariant(t *testing.T) {
	variants := map[string]domain.QuestionPoints{
		"easy":   question(1, crit(1, rbAccuracy, 4, 3)),
		"medium": question(1, crit(2, rbAccuracy, 8, 6)),
		"hard":   question(1, crit(3, rbAccuracy, 12, 9)),
	}
	for name, q := range variants {
		score := mustCalculate(t, domain.RubricScoreInput{
			Questions: []domain.QuestionPoints{q}, Weights: weights(rbAccuracy, 100.0), AssignedQuestions: 1,
		}, domain.DefaultScoringPolicy())
		if got := metricScore(t, score, rbAccuracy); got.Score != 75 {
			t.Errorf("%s variant: metric = %+v, want 75", name, got)
		}
		if score.Overall == nil || *score.Overall != 75 {
			t.Errorf("%s variant: overall = %v, want 75", name, score.Overall)
		}
	}
}

// Two Candidates answer the same two positions with the same quality; one is asked the easy variant at
// position 1 and the hard one at position 2, the other the reverse. Their scores must be identical.
func TestSwappingVariantsBetweenCandidatesChangesNothing(t *testing.T) {
	first := domain.RubricScoreInput{
		Questions: []domain.QuestionPoints{
			question(1, crit(1, rbAccuracy, 4, 3), crit(2, rbProblem, 4, 2)),
			question(2, crit(3, rbAccuracy, 12, 6), crit(4, rbProblem, 12, 9)),
		},
		Weights: weights(rbAccuracy, 60.0, rbProblem, 40.0), AssignedQuestions: 2,
	}
	second := domain.RubricScoreInput{
		Questions: []domain.QuestionPoints{
			question(1, crit(5, rbAccuracy, 12, 9), crit(6, rbProblem, 12, 6)),
			question(2, crit(7, rbAccuracy, 4, 2), crit(8, rbProblem, 4, 3)),
		},
		Weights: weights(rbAccuracy, 60.0, rbProblem, 40.0), AssignedQuestions: 2,
	}
	// Position 1 is 75% of accuracy and 50% of problem solving for the first Candidate; the second has the
	// same shares on the hard variant at position 1 (9/12 and 6/12). Position 2 mirrors it.
	a := mustCalculate(t, first, domain.DefaultScoringPolicy())
	b := mustCalculate(t, second, domain.DefaultScoringPolicy())
	for name, id := range map[string]uuid.UUID{"accuracy": rbAccuracy, "problem solving": rbProblem} {
		if x, y := metricScore(t, a, id), metricScore(t, b, id); x.Score != y.Score {
			t.Errorf("%s: %+v vs %+v, want the same score", name, x, y)
		}
	}
	if a.Overall == nil || b.Overall == nil || *a.Overall != *b.Overall {
		t.Errorf("overall %v vs %v, want the same", a.Overall, b.Overall)
	}
}

// Nothing that reaches grading or scoring carries a difficulty, so a variant cannot be graded or weighted
// differently by accident. If this fails, someone gave the scoring path a difficulty: re-run the live
// comparability check and update the spec before changing it.
func TestNoScoringOrGradingInputCarriesADifficulty(t *testing.T) {
	for _, v := range []any{
		domain.CriterionPoints{}, domain.QuestionPoints{}, domain.RubricScoreInput{}, domain.GradingQuestion{},
		domain.GradingCriterion{}, domain.QuestionGradeInput{}, domain.GradeCriterion{}, domain.GradeTurn{},
		domain.ScoredMetric{}, domain.RubricQuestionScore{}, domain.RubricMetricScore{},
	} {
		typ := reflect.TypeOf(v)
		for i := range typ.NumField() {
			if strings.Contains(strings.ToLower(typ.Field(i).Name), "difficult") {
				t.Errorf("%s has a %s field", typ, typ.Field(i).Name)
			}
		}
	}
}
