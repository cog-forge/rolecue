//go:build ai_live

package ai

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	ed "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/google/uuid"
)

// TestLiveGradingIsComparableAcrossVariants is the live part of the comparability gate of KAN-394
// (spec/SPEC-KAN-394-adaptive-questions.md). It makes billable calls on the configured evaluation route with
// synthetic answers: one question asked at three difficulties (easy, medium, hard), each with a strong, a
// partial and a weak answer, every cell graded twice. The same answer quality must get points that differ by at
// most one across the variants, on the same 0 to 4 scale. It logs points and latency only, never the answers.
// Run it only with the owner's approval: go test -tags ai_live -run TestLiveGradingIsComparableAcrossVariants.
func TestLiveGradingIsComparableAcrossVariants(t *testing.T) {
	cfg, err := config.Load("")
	if err != nil {
		t.Fatal("config invalid")
	}
	adapter, err := NewTaskAdapter(context.Background(), cfg, config.TaskEvaluation)
	if err != nil {
		t.Skip("the evaluation route is not configured")
	}
	t.Logf("evaluation route: provider=%s", cfg.AI.Evaluation.Provider)

	const guide = "0 = no relevant claim, or a wrong one; 1 = names the idea without explaining it; 2 = explains the core " +
		"mechanism correctly but misses the conditions or trade-offs; 3 = explains it correctly with the main condition " +
		"or trade-off; 4 = complete and precise, with trade-offs and a concrete example."
	type variant struct {
		step, question, expected string
		answers                  map[string]string
	}
	variants := []variant{
		{
			step:     "easy",
			question: "What is a database index and why would a team add one?",
			expected: "An index is a separate sorted structure that lets the database find rows without scanning the whole table. It speeds up reads and costs extra storage and slower writes.",
			answers: map[string]string{
				"strong":  "An index is a separate sorted structure, usually a B-tree, that points to the rows, so a query can jump to the matching rows instead of scanning the whole table. Reads on the indexed columns get much faster. The price is extra disk space and slower inserts and updates, because every write also has to update the index, so I only index columns that queries really filter or sort on.",
				"partial": "An index makes searching a table faster, because the database does not have to read every row. You add it on the column you search by.",
				"weak":    "An index is the first page of a table that shows the name of the table. Teams add it to make the table look nicer.",
			},
		},
		{
			step:     "medium",
			question: "A query that filters orders by customer_id and created_at is slow. How would you speed it up?",
			expected: "Look at the plan with EXPLAIN ANALYZE, add a composite index on (customer_id, created_at) with the equality column first, and weigh the extra write cost and size.",
			answers: map[string]string{
				"strong":  "First I run EXPLAIN ANALYZE to see whether it is a sequential scan. Then I add a composite B-tree index on (customer_id, created_at), equality column first and the range column second, so one index serves the filter and the ordering. I check the plan again afterwards. The trade-off is slower writes and more disk, so I drop indexes that nothing uses.",
				"partial": "I would add an index on the columns in the WHERE clause, customer_id and created_at, and look at the query plan to see it is used.",
				"weak":    "I would restart the database and add more memory to the server, because that makes every query faster.",
			},
		},
		{
			step:     "hard",
			question: "A composite index on (customer_id, created_at) exists, but the planner still runs a sequential scan on a 200 million row orders table. How do you diagnose and fix it?",
			expected: "Compare the estimated and actual rows in EXPLAIN ANALYZE, refresh statistics with ANALYZE, check selectivity and the column order against the predicates, consider a partial or covering index, and weigh bloat and cost settings.",
			answers: map[string]string{
				"strong":  "I start with EXPLAIN (ANALYZE, BUFFERS) and compare estimated with actual rows. If they are far apart, the statistics are stale, so I run ANALYZE or raise the statistics target on the skewed column. I also check that the predicates match the index order, and that the filter is selective: if most rows match, a sequential scan really is cheaper. Then I consider a partial or covering index for the hot case, check index bloat, and look at random_page_cost on SSDs. Each fix costs write speed or space, so I measure before and after.",
				"partial": "I would run EXPLAIN ANALYZE and see why the planner does not use the index, then run ANALYZE so the statistics are fresh. Maybe the index order does not match the query.",
				"weak":    "I would drop the index and create the same one again, and if that does not help I would move the table to a bigger server.",
			},
		},
	}
	criterion := ed.GradeCriterion{ID: uuid.New(), Key: "C1", MetricID: uuid.New(), MetricName: "Technical accuracy", Name: "Explains the mechanism and its trade-offs", MaxPoints: 4, ScoringGuide: guide}

	points := map[string][]int32{} // answer quality -> every grade across variants and runs
	for _, v := range variants {
		for _, quality := range []string{"strong", "partial", "weak"} {
			for run := 1; run <= 2; run++ {
				time.Sleep(2 * time.Second)
				start := time.Now()
				grade, err := adapter.GradeQuestion(context.Background(), ed.QuestionGradeInput{
					QuestionPosition: 1, RubricName: "Technical explanation", ExpectedAnswer: v.expected,
					Criteria: []ed.GradeCriterion{criterion},
					Turns:    []ed.GradeTurn{{Position: 1, Kind: "core", Question: v.question, Answer: v.answers[quality]}},
				})
				if err != nil {
					t.Fatalf("%s/%s grading failed (%s)", v.step, quality, llmFailureReason(err))
				}
				got := grade.Criteria[0].Points
				points[quality] = append(points[quality], got)
				t.Logf("variant=%s quality=%s run=%d points=%d/4 elapsed=%s", v.step, quality, run, got, time.Since(start).Round(time.Millisecond))
			}
		}
	}
	for quality, all := range points {
		lo, hi := slices.Min(all), slices.Max(all)
		t.Logf("quality=%s points across the variants: min=%d max=%d", quality, lo, hi)
		if hi-lo > 1 {
			t.Errorf("%s answers got %v across the easy, medium and hard variants: more than one step apart", quality, all)
		}
	}
	if slices.Min(points["strong"]) <= slices.Max(points["weak"]) {
		t.Errorf("a strong answer scored no higher than a weak one: strong %v, weak %v", points["strong"], points["weak"])
	}
}
