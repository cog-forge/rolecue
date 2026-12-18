package service

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
)

// plannedInput is the grading input Evaluate builds for position, so a test can grade it early the same way.
func plannedInput(t *testing.T, repository *fakeInterviewRepository, position int32) domain.QuestionGradeInput {
	t.Helper()
	plan, err := planGrading(repository.turns, repository.questions, redactionNames(*repository.record), endReason(*repository.record))
	if err != nil {
		t.Fatalf("planGrading() error = %v", err)
	}
	for _, in := range plan.inputs {
		if in.QuestionPosition == position {
			return in
		}
	}
	t.Fatalf("no planned input for question %d", position)
	return domain.QuestionGradeInput{}
}

// The last question is still being graded early when the session ends: Evaluate waits for that call instead of
// grading the question a second time.
func TestEvaluateJoinsInFlightEarlyGrade(t *testing.T) {
	repository := workedExampleRepository()
	grader := pointsGrader(workedExamplePoints())
	scoring := newScoringForTest(t, repository, grader)
	in := plannedInput(t, repository, 2)
	finish, started := scoring.graded.begin(scoringInterviewID, in)
	if !started {
		t.Fatal("begin must start")
	}
	go func() {
		time.Sleep(50 * time.Millisecond)
		grade, err := grader.GradeQuestion(context.Background(), in)
		finish(grade, err)
	}()
	if err := scoring.Evaluate(context.Background(), scoringInterviewID); err != nil {
		t.Fatalf("Evaluate() error = %v", err)
	}
	if grader.calls() != 2 {
		t.Fatalf("grader calls = %d, want 2 (question 2 graded once, early)", grader.calls())
	}
	if repository.saved == nil || repository.saved.Overall == nil {
		t.Fatal("evaluation not saved with an overall")
	}
}

// The early call Evaluate joined fails: Evaluate grades the question itself and the report is still produced.
func TestEvaluateRegradesWhenJoinedGradeFails(t *testing.T) {
	repository := workedExampleRepository()
	grader := pointsGrader(workedExamplePoints())
	scoring := newScoringForTest(t, repository, grader)
	in := plannedInput(t, repository, 2)
	finish, _ := scoring.graded.begin(scoringInterviewID, in)
	go func() {
		time.Sleep(50 * time.Millisecond)
		_, _ = grader.GradeQuestion(context.Background(), in)
		finish(domain.QuestionGrade{}, errors.New("early call failed"))
	}()
	if err := scoring.Evaluate(context.Background(), scoringInterviewID); err != nil {
		t.Fatalf("Evaluate() error = %v", err)
	}
	if grader.calls() != 3 {
		t.Fatalf("grader calls = %d, want 3 (question 2 graded again after the early failure)", grader.calls())
	}
	if repository.marked || repository.saved == nil {
		t.Fatal("the evaluation must complete")
	}
}

// sessionFixture is four core questions of a running practice session: the first with a follow-up, the third
// skipped. Questions 1, 2 and 4 need a grading call; 3 counts 0 without one.
func sessionFixture() *latencyRepository {
	record := completedPracticeRecord()
	record.CompletedAt, record.QuestionCount = nil, 4
	return &latencyRepository{fakeInterviewRepository: fakeInterviewRepository{
		record: record, questions: gradedQuestions(4), metrics: scoringCatalog,
		turns: []domain.TurnRecord{
			{Position: 1, QuestionNumber: 1, Kind: domain.TurnCore, Question: "How would you index a table?", Answer: text("I would add a B-tree index on the filtered column.")},
			{Position: 2, QuestionNumber: 1, Kind: domain.TurnFollowUp, Question: "What does it cost?", Answer: text("Writes get slower.")},
			{Position: 3, QuestionNumber: 2, Kind: domain.TurnCore, Question: "How do you cache reads?", Answer: text("Use a read-through cache with a TTL.")},
			{Position: 4, QuestionNumber: 3, Kind: domain.TurnCore, Question: "Explain sharding.", Skipped: true},
			{Position: 5, QuestionNumber: 4, Kind: domain.TurnCore, Question: "How do you roll back?", Answer: text("Keep the previous release and switch traffic back.")},
		},
	}}
}

func sessionPoints() map[int32][]int32 {
	return map[int32][]int32{1: {2, 2, 3}, 2: {1, 2, 2}, 4: {0, 3, 5}}
}

// eventually polls cond for up to two seconds.
func eventually(t *testing.T, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

// The scores of a session graded question by question while it ran equal those of the same session graded
// only at its end (KAN-393 acceptance 1), and the end makes no call for a question already graded.
func TestPrepareGradesThenEvaluateEquivalent(t *testing.T) {
	cold := sessionFixture()
	cold.complete()
	coldScoring := newScoringForTest(t, &cold.fakeInterviewRepository, pointsGrader(sessionPoints()))
	if err := coldScoring.Evaluate(context.Background(), scoringInterviewID); err != nil {
		t.Fatalf("cold Evaluate() error = %v", err)
	}

	early := sessionFixture()
	grader := pointsGrader(sessionPoints())
	scoring, err := NewScoring(early, grader)
	if err != nil {
		t.Fatalf("NewScoring() error = %v", err)
	}
	scoring.PrepareGrades(context.Background(), scoringInterviewID)
	eventually(t, "three early grades", func() bool {
		return grader.calls() == 3 && scoring.graded.size() == 3 && scoring.earlyIdle()
	})
	early.complete()
	if err := scoring.Evaluate(context.Background(), scoringInterviewID); err != nil {
		t.Fatalf("Evaluate() error = %v", err)
	}
	if grader.calls() != 3 {
		t.Fatalf("grader calls = %d, want 3: the end must reuse every early grade", grader.calls())
	}
	if cold.saved == nil || early.saved == nil {
		t.Fatal("both paths must save an evaluation")
	}
	if !reflect.DeepEqual(*cold.saved, *early.saved) {
		t.Fatalf("early path saved\n%+v\nwant the end-only result\n%+v", *early.saved, *cold.saved)
	}
}

// Preparing again after a question was graded early makes no new call: only the questions without a grade are
// graded, and a second preparation while one runs joins it.
func TestPrepareGradesOnlyGradesWhatIsMissing(t *testing.T) {
	repository := sessionFixture()
	grader := pointsGrader(sessionPoints())
	grader.delay = 30 * time.Millisecond
	scoring, _ := NewScoring(repository, grader)
	scoring.PrepareGrades(context.Background(), scoringInterviewID)
	scoring.PrepareGrades(context.Background(), scoringInterviewID)
	eventually(t, "early grades", func() bool { return scoring.graded.size() == 3 && scoring.earlyIdle() })
	scoring.PrepareGrades(context.Background(), scoringInterviewID)
	time.Sleep(30 * time.Millisecond)
	eventually(t, "idle", scoring.earlyIdle)
	if grader.calls() != 3 {
		t.Fatalf("grader calls = %d, want 3", grader.calls())
	}
}

func TestPrepareGradesSkipsCompletedEvaluation(t *testing.T) {
	repository := sessionFixture()
	repository.record.EvaluationStatus = domain.EvaluationCompleted
	grader := pointsGrader(sessionPoints())
	scoring, _ := NewScoring(repository, grader)
	scoring.PrepareGrades(context.Background(), scoringInterviewID)
	time.Sleep(50 * time.Millisecond)
	eventually(t, "idle", scoring.earlyIdle)
	if grader.calls() != 0 || scoring.graded.size() != 0 {
		t.Fatalf("calls = %d, entries = %d; a completed evaluation must not be graded again", grader.calls(), scoring.graded.size())
	}
}

// An early failure is never the evaluation's failure: nothing is marked, and the end grades the question.
func TestPrepareGradesFailureDoesNotMarkFailed(t *testing.T) {
	repository := sessionFixture()
	grader := newFlakyGrader(pointsGrader(sessionPoints()), errors.New("invalid grading output"), map[int32]int{2: 1})
	scoring, _ := NewScoring(repository, grader)
	scoring.PrepareGrades(context.Background(), scoringInterviewID)
	eventually(t, "early grades", func() bool { return grader.callsOf(2) == 1 && scoring.earlyIdle() })
	if repository.marked {
		t.Fatal("an early failure must not mark the evaluation failed")
	}
	repository.complete()
	if err := scoring.Evaluate(context.Background(), scoringInterviewID); err != nil {
		t.Fatalf("Evaluate() error = %v", err)
	}
	if grader.callsOf(2) != 2 || grader.callsOf(1) != 1 || repository.saved == nil {
		t.Fatalf("q1 calls = %d, q2 calls = %d; the end must grade only the failed question", grader.callsOf(1), grader.callsOf(2))
	}
}

// With every early slot taken, preparing grades nothing and holds nothing; the end grades the session.
func TestPrepareGradesDropsWhenLimitFull(t *testing.T) {
	repository := sessionFixture()
	grader := pointsGrader(sessionPoints())
	scoring, _ := NewScoring(repository, grader)
	for range earlyGradingLimit {
		scoring.early <- struct{}{}
	}
	scoring.PrepareGrades(context.Background(), scoringInterviewID)
	time.Sleep(50 * time.Millisecond)
	if grader.calls() != 0 {
		t.Fatalf("grader calls = %d, want none while the early limit is full", grader.calls())
	}
	for range earlyGradingLimit {
		<-scoring.early
	}
	repository.complete()
	if err := scoring.Evaluate(context.Background(), scoringInterviewID); err != nil {
		t.Fatalf("Evaluate() error = %v", err)
	}
	if grader.calls() != 3 || repository.saved == nil {
		t.Fatalf("grader calls = %d, want the end to grade all 3", grader.calls())
	}
}

type panicGrader struct{}

func (g *panicGrader) GradeQuestion(context.Context, domain.QuestionGradeInput) (domain.QuestionGrade, error) {
	panic("ANSWER TEXT MUST NOT LEAK")
}

func TestPrepareGradesSurvivesPanic(t *testing.T) {
	repository := sessionFixture()
	scoring, _ := NewScoring(repository, &panicGrader{})
	scoring.PrepareGrades(context.Background(), scoringInterviewID)
	time.Sleep(30 * time.Millisecond)
	eventually(t, "idle", scoring.earlyIdle)
	if repository.marked || scoring.graded.size() != 0 {
		t.Fatalf("marked = %v, entries = %d; a panicking early grade must leave nothing behind", repository.marked, scoring.graded.size())
	}
}

// PrepareGrades runs on the interview's path: it returns at once, whatever the grader does.
func TestPrepareGradesReturnsAtOnce(t *testing.T) {
	repository := sessionFixture()
	grader := pointsGrader(sessionPoints())
	grader.delay = time.Second
	scoring, _ := NewScoring(repository, grader)
	started := time.Now()
	scoring.PrepareGrades(context.Background(), scoringInterviewID)
	if elapsed := time.Since(started); elapsed > 50*time.Millisecond {
		t.Fatalf("PrepareGrades took %v, want it to return at once", elapsed)
	}
	eventually(t, "idle", scoring.earlyIdle)
}
