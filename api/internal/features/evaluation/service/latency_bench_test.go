package service

import (
	"context"
	"math/rand/v2"
	"os"
	"slices"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/google/uuid"
)

// latencyRepository is a fakeInterviewRepository a session can grow while grading reads it: the turns and the
// completion are guarded, so the latency report can add answers while early grades run.
type latencyRepository struct {
	fakeInterviewRepository
	mu sync.Mutex
}

func (r *latencyRepository) InterviewRecord(ctx context.Context, id uuid.UUID) (domain.InterviewRecord, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.fakeInterviewRepository.InterviewRecord(ctx, id)
}

func (r *latencyRepository) InterviewTurns(context.Context, uuid.UUID) ([]domain.TurnRecord, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return slices.Clone(r.turns), nil
}

func (r *latencyRepository) SaveInterviewEvaluation(ctx context.Context, id uuid.UUID, evaluation domain.Evaluation) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.fakeInterviewRepository.SaveInterviewEvaluation(ctx, id, evaluation)
}

func (r *latencyRepository) MarkInterviewEvaluationFailed(ctx context.Context, id uuid.UUID) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.fakeInterviewRepository.MarkInterviewEvaluationFailed(ctx, id)
}

func (r *latencyRepository) answer(position int32) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.turns = append(r.turns, domain.TurnRecord{
		Position: position, QuestionNumber: position, Kind: domain.TurnCore,
		Question: "Question " + strconv.Itoa(int(position)), Answer: text("Answer number " + strconv.Itoa(int(position)) + " in full."),
	})
}

func (r *latencyRepository) complete() {
	r.mu.Lock()
	defer r.mu.Unlock()
	completed := time.Now()
	r.record.CompletedAt = &completed
}

// sleepGrader is the fake provider of the latency report: every call takes latency ± jitter, honours ctx, and
// returns a valid grade.
type sleepGrader struct {
	inner   *fakeGrader
	latency time.Duration
	jitter  time.Duration
}

func (g *sleepGrader) GradeQuestion(ctx context.Context, in domain.QuestionGradeInput) (domain.QuestionGrade, error) {
	wait := g.latency
	if g.jitter > 0 {
		wait += time.Duration(rand.Int64N(int64(2*g.jitter))) - g.jitter
	}
	select {
	case <-time.After(wait):
	case <-ctx.Done():
		return domain.QuestionGrade{}, ctx.Err()
	}
	return g.inner.GradeQuestion(ctx, in)
}

// simulateSession runs one session of n core questions that end gap apart and returns the time from the
// session's end to its saved evaluation. With early, each question is prepared as it ends (KAN-393).
func simulateSession(t testing.TB, n int, latency, jitter, gap time.Duration, early bool) time.Duration {
	t.Helper()
	points := map[int32][]int32{}
	for i := 1; i <= n; i++ {
		points[int32(i)] = []int32{1, 2, 3}
	}
	record := completedPracticeRecord()
	record.CompletedAt, record.QuestionCount = nil, int32(n)
	repository := &latencyRepository{fakeInterviewRepository: fakeInterviewRepository{
		record: record, questions: gradedQuestions(n), metrics: scoringCatalog,
	}}
	scoring, err := NewScoring(repository, &sleepGrader{inner: pointsGrader(points), latency: latency, jitter: jitter})
	if err != nil {
		t.Fatalf("NewScoring() error = %v", err)
	}
	for i := 1; i <= n; i++ {
		repository.answer(int32(i))
		if early {
			prepareForLatency(scoring)
		}
		if i < n {
			time.Sleep(gap)
		}
	}
	repository.complete()
	started := time.Now()
	if err := scoring.Evaluate(context.Background(), scoringInterviewID); err != nil {
		t.Fatalf("Evaluate() error = %v", err)
	}
	elapsed := time.Since(started)
	if repository.saved == nil {
		t.Fatal("no evaluation saved")
	}
	return elapsed
}

func envDuration(t testing.TB, name string, fallback time.Duration) time.Duration {
	raw := os.Getenv(name)
	if raw == "" {
		return fallback
	}
	value, err := time.ParseDuration(raw)
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return value
}

func envInt(t testing.TB, name string, fallback int) int {
	raw := os.Getenv(name)
	if raw == "" {
		return fallback
	}
	value, err := strconv.Atoi(raw)
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return value
}

// TestGradingLatencyReport measures session end → report ready with a fake grader (never a real provider).
// Durations are scaled down by RC_GRADING_LATENCY_SCALE so a run takes seconds; the report prints them
// unscaled. Run: RC_GRADING_LATENCY=1 go test ./internal/features/evaluation/service -run TestGradingLatencyReport -v
func TestGradingLatencyReport(t *testing.T) {
	if os.Getenv("RC_GRADING_LATENCY") != "1" {
		t.Skip("latency report: set RC_GRADING_LATENCY=1 to run")
	}
	scale, err := strconv.ParseFloat(os.Getenv("RC_GRADING_LATENCY_SCALE"), 64)
	if err != nil || scale <= 0 {
		scale = 0.02
	}
	n := envInt(t, "RC_GRADING_LATENCY_N", 8)
	runs := envInt(t, "RC_GRADING_LATENCY_RUNS", 20)
	latency := envDuration(t, "RC_GRADING_LATENCY_CALL", 6*time.Second)
	jitter := envDuration(t, "RC_GRADING_LATENCY_JITTER", 2*time.Second)
	gap := envDuration(t, "RC_GRADING_LATENCY_GAP", 10*time.Second)
	scaled := func(d time.Duration) time.Duration { return time.Duration(float64(d) * scale) }
	for _, early := range latencyModes() {
		samples := make([]time.Duration, 0, runs)
		for range runs {
			samples = append(samples, simulateSession(t, n, scaled(latency), scaled(jitter), scaled(gap), early))
		}
		slices.Sort(samples)
		unscale := func(d time.Duration) time.Duration {
			return time.Duration(float64(d) / scale).Round(10 * time.Millisecond)
		}
		t.Logf("early=%v n=%d call=%v±%v gap=%v runs=%d: p50=%v p95=%v max=%v",
			early, n, latency, jitter, gap, runs,
			unscale(samples[len(samples)/2]), unscale(samples[(len(samples)*95+99)/100-1]), unscale(samples[len(samples)-1]))
	}
}

// latencyModes are the paths the report compares: grading only at the end (before KAN-393), and grading each
// question as it ends.
func latencyModes() []bool { return []bool{false, true} }

func prepareForLatency(s *Scoring) { s.PrepareGrades(context.Background(), scoringInterviewID) }
