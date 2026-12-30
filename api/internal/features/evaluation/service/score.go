package service

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmerr"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

const (
	// gradingConcurrency bounds the parallel grading calls of one evaluation. With the 30 s route budget and
	// the default 8 questions a session fits in two waves, well inside the interview service's 2 minute bound.
	gradingConcurrency = 4
	// maxSummaryRunes bounds the session summary, which joins the one-sentence summaries of the questions.
	maxSummaryRunes = 3500
	// failureWriteTimeout bounds the write that marks an evaluation failed. That write runs even when the
	// evaluation's own context is done, so a timed out evaluation is not left pending forever.
	failureWriteTimeout = 10 * time.Second
)

// InterviewRepository is the persistence contract of evaluation and reports. SaveInterviewEvaluation runs
// in one transaction and locks the interview row itself.
type InterviewRepository interface {
	InterviewRecord(ctx context.Context, interviewID uuid.UUID) (domain.InterviewRecord, error)
	InterviewTurns(ctx context.Context, interviewID uuid.UUID) ([]domain.TurnRecord, error)
	GradingQuestions(ctx context.Context, interviewID uuid.UUID) ([]domain.GradingQuestion, error)
	// UnansweredQuestion is the delivered core question without an answer, nil when there is none.
	UnansweredQuestion(ctx context.Context, interviewID uuid.UUID) (*domain.UnansweredQuestion, error)
	// AssignedQuestions is the text of every core question of the session.
	AssignedQuestions(ctx context.Context, interviewID uuid.UUID) ([]domain.AssignedQuestion, error)
	InterviewResults(ctx context.Context, interviewID uuid.UUID) (domain.StoredResults, error)
	SaveInterviewEvaluation(ctx context.Context, interviewID uuid.UUID, evaluation domain.Evaluation) error
	MarkInterviewEvaluationFailed(ctx context.Context, interviewID uuid.UUID) error
	ListMetrics(ctx context.Context) ([]domain.Metric, error)
	ListWeights(ctx context.Context, postingID uuid.UUID) ([]domain.Weight, error)
	// RecordTranscriptRead audits a Recruiter reading the question-and-answer text of a recruitment interview.
	RecordTranscriptRead(ctx context.Context, recruiterID, applicationID, interviewID uuid.UUID) error
}

// Scoring evaluates completed interviews and builds their reports. It is separate from Service, which
// manages the posting weights, so the weights contract stays as it is.
type Scoring struct {
	repository InterviewRepository
	grader     Grader
	policy     domain.ScoringPolicy
	retry      llmerr.Policy
	graded     *gradeCache
	cache      cache.Store
	// early is the process-wide slot pool of early grading calls (KAN-393); earlyRunning counts the early work
	// still running.
	early        chan struct{}
	earlyRunning atomic.Int64
}

// SetCache installs the optional cache store; nil disables caching.
func (s *Scoring) SetCache(c cache.Store) { s.cache = c }

// NewScoring builds the evaluation service around an interview repository and a rubric grader.
func NewScoring(repository InterviewRepository, grader Grader) (*Scoring, error) {
	if repository == nil {
		return nil, fmt.Errorf("interview evaluation repository is required")
	}
	if grader == nil {
		return nil, fmt.Errorf("interview grader is required")
	}
	return &Scoring{repository: repository, grader: grader, policy: domain.DefaultScoringPolicy(),
		retry: defaultGradeRetry(), graded: newGradeCache(), early: make(chan struct{}, earlyGradingLimit)}, nil
}

// Evaluate grades a completed interview with its rubrics (KAN-334). It is the interview service's Evaluator
// hook, called once after the first completion and again by its claim-and-retry path. Each answered core
// question that has a rubric and an expected answer is graded in its own model call, together with its
// follow-ups; the pure calculator then turns the criterion points into question, metric and overall scores,
// and everything is saved in one transaction.
//
//   - A completed evaluation is a no-op: no second model call, no rewrite.
//   - A result a retry could not change (nothing answered, nothing gradable, a metric no question covered)
//     completes with a withheld overall and a stored reason; it never counts as a failure.
//   - A grader, calculator or save error marks the evaluation failed and writes nothing else, so the claim and
//     retry mechanism can run it again.
func (s *Scoring) Evaluate(ctx context.Context, interviewID uuid.UUID) error {
	ctx = aiusage.WithInterview(ctx, interviewID)
	record, err := s.repository.InterviewRecord(ctx, interviewID)
	if err != nil {
		return err
	}
	if record.EvaluationStatus == domain.EvaluationCompleted {
		return nil
	}
	if record.CompletedAt == nil {
		return apperror.New(apperror.CodeInterviewNotCompleted, "interview is not completed")
	}
	turns, err := s.repository.InterviewTurns(ctx, interviewID)
	if err != nil {
		return err
	}
	questions, err := s.repository.GradingQuestions(ctx, interviewID)
	if err != nil {
		return err
	}
	metrics, err := s.weights(ctx, record)
	if err != nil {
		return s.fail(ctx, interviewID, err)
	}
	plan, err := planGrading(turns, questions, redactionNames(record), endReason(record))
	if err != nil {
		return s.fail(ctx, interviewID, err)
	}
	var evaluation domain.Evaluation
	switch {
	case plan.answered == 0 && len(plan.zeros) == 0:
		evaluation = withheldEvaluation(domain.WithheldNoAnswers, metrics)
	case len(plan.inputs) == 0 && len(plan.zeros) == 0:
		evaluation = withheldEvaluation(domain.WithheldNoGradableQuestions, metrics)
	default:
		done := logger.Start(ctx, "evaluation.grade",
			logger.String("interview_id", interviewID.String()),
			logger.Int("assigned_count", int(record.QuestionCount)),
			logger.Int("answered_count", plan.answered),
			logger.Int("graded_count", len(plan.inputs)),
			logger.Int("metric_count", len(metrics)),
		)
		grades, gradeErr := s.gradeAll(ctx, interviewID, plan.inputs)
		done(gradeErr)
		if gradeErr != nil {
			return s.fail(ctx, interviewID, gradeErr)
		}
		evaluation, err = s.buildEvaluation(record, plan, append(grades, plan.zeros...), metrics, s.policyFor(record, plan))
		if err != nil {
			return s.fail(ctx, interviewID, err)
		}
	}
	if err := s.repository.SaveInterviewEvaluation(ctx, interviewID, evaluation); err != nil {
		// A failed save is marked failed too, so the report is honest and a repeated Complete can start the
		// evaluation again (see interview service Complete); left pending it would look in flight forever.
		return s.fail(ctx, interviewID, err)
	}
	if s.cache != nil {
		ns := []string{cache.NSAdminOverview()}
		if record.RecruiterID != nil && *record.RecruiterID != uuid.Nil {
			ns = append(ns, cache.NSRecruiterOverview(*record.RecruiterID), cache.NSQBankPerf(*record.RecruiterID))
		}
		s.cache.Bump(ns...)
	}
	s.graded.forget(interviewID)
	overall := ""
	if evaluation.Overall != nil {
		overall = strconv.FormatFloat(*evaluation.Overall, 'f', 2, 64)
	}
	logger.FromContext(ctx).Info("interview evaluation completed",
		logger.Op("evaluation.complete"),
		logger.String("interview_id", interviewID.String()),
		logger.String("outcome", string(evaluation.Outcome)),
		logger.String("withheld_reason", string(evaluation.Reason)),
		logger.String("score", overall),
		logger.Int("injection_flagged", boolInt(evaluation.InjectionFlagged)),
		logger.Int("graded_count", len(evaluation.Questions)),
		logger.Int("metric_count", len(evaluation.Metrics)),
	)
	return nil
}

// fail marks the evaluation failed and returns the cause as an internal error. It is logged by the caller
// and never shown to a client.
func (s *Scoring) fail(ctx context.Context, interviewID uuid.UUID, cause error) error {
	failure := apperror.Wrap(apperror.CodeInternal, "interview evaluation failed", cause)
	markCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), failureWriteTimeout)
	defer cancel()
	if err := s.repository.MarkInterviewEvaluationFailed(markCtx, interviewID); err != nil {
		return errors.Join(failure, fmt.Errorf("mark evaluation failed: %w", err))
	}
	return failure
}

// weights returns the metrics the overall is weighted over: the posting's saved weights, or every catalog
// metric with an equal weight (the defaults, which are never stored) for practice and for a posting without
// saved weights.
func (s *Scoring) weights(ctx context.Context, record domain.InterviewRecord) ([]domain.ScoredMetric, error) {
	var saved []domain.Weight
	if record.PostingID != nil {
		var err error
		if saved, err = s.repository.ListWeights(ctx, *record.PostingID); err != nil {
			return nil, err
		}
	}
	catalog, err := s.repository.ListMetrics(ctx)
	if err != nil {
		return nil, err
	}
	return scoredMetrics(saved, catalog)
}

// scoredMetrics returns the saved posting weights when there are any. Otherwise every catalog metric counts
// equally. Weights must be finite, not negative, and add up to more than zero.
func scoredMetrics(saved []domain.Weight, catalog []domain.Metric) ([]domain.ScoredMetric, error) {
	if len(saved) > 0 {
		metrics := make([]domain.ScoredMetric, 0, len(saved))
		sum := 0.0
		for _, weight := range saved {
			if math.IsNaN(weight.Percentage) || math.IsInf(weight.Percentage, 0) || weight.Percentage < 0 {
				return nil, fmt.Errorf("evaluation weight of %s is invalid", weight.Name)
			}
			sum += weight.Percentage
			metrics = append(metrics, domain.ScoredMetric{MetricID: weight.MetricID, Name: weight.Name, Weight: weight.Percentage})
		}
		if sum <= 0 {
			return nil, errors.New("evaluation weights add up to zero")
		}
		return metrics, nil
	}
	if len(catalog) == 0 {
		return nil, errors.New("evaluation metrics catalog is empty")
	}
	metrics := make([]domain.ScoredMetric, 0, len(catalog))
	for _, metric := range catalog {
		metrics = append(metrics, domain.ScoredMetric{MetricID: metric.ID, Name: metric.Name, Weight: 1})
	}
	return metrics, nil
}

// gradingPlan is what a session gives the grader: one input per gradable answered core question, and the
// core turn of each question for its feedback.
type gradingPlan struct {
	inputs   []domain.QuestionGradeInput
	coreTurn map[int32]int32
	// answered counts the assigned questions with at least one non-empty answer (graded or not).
	answered int
	// zeros are the grades of the questions that count 0 without a grading call: skipped ones, and unanswered
	// ones of a session that was left or stopped early.
	zeros []domain.QuestionGrade
	// unanswered counts the gradable questions left out of the score because nothing answered them.
	unanswered int
}

// countsUnanswered reports whether a question nothing answered scores 0. Leaving, the early stop after weak
// answers and running out of time are the Candidate's own doing, so they must not beat skipping. A session
// lost to inactivity may be a lost connection and leaves the question out instead.
func countsUnanswered(endReason string) bool {
	return endReason == domain.EndReasonLeft || endReason == domain.EndReasonStoppedEarly || endReason == domain.EndReasonTimedOut
}

func endReason(record domain.InterviewRecord) string {
	if record.EndReason == nil {
		return ""
	}
	return *record.EndReason
}

// policyFor withholds the overall of an abandoned recruitment session with questions left out: inactivity may
// be a lost connection, so they are not zeros, but an overall over fewer questions would rank above finished
// sessions.
func (s *Scoring) policyFor(record domain.InterviewRecord, plan gradingPlan) domain.ScoringPolicy {
	policy := s.policy
	if record.Type == domain.InterviewTypeRecruitment && endReason(record) == domain.EndReasonAbandoned && plan.unanswered > 0 {
		policy.PartialSession = domain.PartialSessionWithhold
	}
	return policy
}

// planGrading groups the turns by the core question they belong to and builds one grading input per answered
// question that has a rubric with criteria and an expected answer. A question without them (a legacy or
// hand-added question) is not graded: it counts as an unscored question of a partial session, and the
// missing-coverage policy decides whether an overall can still be given. A turn that maps to no assigned
// question means the conversation and the assignment disagree; that is an error, never a guess.
func planGrading(turns []domain.TurnRecord, questions []domain.GradingQuestion, redact []string, endReason string) (gradingPlan, error) {
	byPosition := make(map[int32]domain.GradingQuestion, len(questions))
	for _, q := range questions {
		byPosition[q.Position] = q
	}
	plan := gradingPlan{coreTurn: map[int32]int32{}}
	answers := make(map[int32][]domain.GradeTurn)
	skipped := map[int32]bool{}
	for _, turn := range turns {
		if _, ok := byPosition[turn.QuestionNumber]; !ok {
			return gradingPlan{}, fmt.Errorf("turn %d belongs to core question %d, which was not assigned", turn.Position, turn.QuestionNumber)
		}
		if turn.Kind == domain.TurnCore {
			if _, seen := plan.coreTurn[turn.QuestionNumber]; !seen {
				plan.coreTurn[turn.QuestionNumber] = turn.Position
			}
			skipped[turn.QuestionNumber] = skipped[turn.QuestionNumber] || turn.Skipped
		}
		if turn.Answer == nil || strings.TrimSpace(*turn.Answer) == "" {
			continue
		}
		answers[turn.QuestionNumber] = append(answers[turn.QuestionNumber], domain.GradeTurn{
			Position: turn.Position, Kind: turn.Kind, Question: scorerQuestion(turn), Answer: *turn.Answer,
		})
	}
	for _, q := range questions {
		// One test for both paths: a question that could not be graded when answered is not a zero when skipped.
		gradable := q.RubricID != nil && len(q.Criteria) > 0 && strings.TrimSpace(q.ExpectedAnswer) != ""
		if skipped[q.Position] {
			if gradable {
				plan.zeros = append(plan.zeros, skippedGrade(q))
			}
			continue
		}
		answered := answers[q.Position]
		if len(answered) == 0 {
			// A recording that could not be transcribed is our failure, never a zero.
			switch {
			case !gradable || q.RecordingFailed:
			case countsUnanswered(endReason):
				grade := skippedGrade(q)
				grade.NotAsked = !q.Delivered
				plan.zeros = append(plan.zeros, grade)
			default:
				plan.unanswered++
			}
			continue
		}
		plan.answered++
		if !gradable {
			continue
		}
		criteria := make([]domain.GradeCriterion, 0, len(q.Criteria))
		for i, c := range q.Criteria {
			criteria = append(criteria, domain.GradeCriterion{
				ID: c.ID, Key: "C" + strconv.Itoa(i+1), MetricID: c.MetricID, MetricName: c.MetricName,
				Name: c.Name, MaxPoints: c.MaxPoints, ScoringGuide: c.ScoringGuide,
			})
		}
		plan.inputs = append(plan.inputs, domain.QuestionGradeInput{
			QuestionPosition: q.Position, RubricName: q.RubricName, RubricDescription: q.RubricDescription,
			ExpectedAnswer: q.ExpectedAnswer, Probes: q.Probes, RedFlags: q.RedFlags, Criteria: criteria, Turns: answered, RedactNames: redact,
		})
	}
	return plan, nil
}

// skippedGrade is the result of a question that counts 0 without grading (passed on purpose, KAN-410, or left
// unanswered when the Candidate left): 0 points on every criterion, with nothing to quote.
func skippedGrade(q domain.GradingQuestion) domain.QuestionGrade {
	grade := domain.QuestionGrade{QuestionPosition: q.Position}
	for _, c := range q.Criteria {
		grade.Criteria = append(grade.Criteria, domain.CriterionGrade{CriterionID: c.ID, MetricID: c.MetricID, MaxPoints: c.MaxPoints})
	}
	return grade
}

// errGradeUnfinished settles a cache entry whose grading call ended without a result (a panic).
var errGradeUnfinished = errors.New("grading call did not finish")

// gradeAll grades every question with at most gradingConcurrency calls in flight. Each call sees one question
// only, so an injected answer can move the points of its own question and never those of another (KAN-279).
//
// A call that fails for a transient provider reason is repeated on its own, with a backoff, inside the
// evaluation's time bound (KAN-383); the questions already graded are never asked again, in this run or, while
// the process lives, in the next claim of the same session (gradeCache). A transient failure that outlasts its
// repeats does not cancel the other questions: they finish and are kept for the next claim. Any other error
// (a provider rejection, an invalid grade, a panic) is final and cancels the calls still running. The session is
// scored only when every question has a grade: one missing grade fails the evaluation, as before.
func (s *Scoring) gradeAll(ctx context.Context, interviewID uuid.UUID, inputs []domain.QuestionGradeInput) ([]domain.QuestionGrade, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	grades := make([]domain.QuestionGrade, len(inputs))
	errs := make([]error, len(inputs))
	slots := make(chan struct{}, gradingConcurrency)
	var wg sync.WaitGroup
	for i, input := range inputs {
		wg.Add(1)
		slots <- struct{}{}
		go func() {
			defer wg.Done()
			defer func() { <-slots }()
			defer func() {
				// The panic value is not kept: it can carry the answer text the grader was given.
				if recovered := recover(); recovered != nil {
					errs[i] = fmt.Errorf("grader panicked (%T)", recovered)
					cancel()
				}
			}()
			if err := ctx.Err(); err != nil {
				errs[i] = err
				return
			}
			// A grade made while the session ran (KAN-393), or one still being made for the same input, is
			// used instead of a new call; a failed or missing one is graded here.
			if grade, ok := s.graded.wait(ctx, interviewID, input); ok {
				grades[i] = grade
				logger.FromContext(ctx).Debug("question grade reused", logger.Op("evaluation.grade"), logger.Int("question_position", int(input.QuestionPosition)))
				return
			}
			finish, started := s.graded.begin(interviewID, input)
			if !started {
				// Another call began between the two looks; join it once, else grade without the cache.
				if grade, ok := s.graded.wait(ctx, interviewID, input); ok {
					grades[i] = grade
					return
				}
				finish = func(domain.QuestionGrade, error) {}
			}
			settled := false
			defer func() {
				if !settled {
					finish(domain.QuestionGrade{}, errGradeUnfinished)
				}
			}()
			policy := s.retry
			policy.OnRetry = func(retry int, cause error) {
				logger.FromContext(ctx).Warn("grading call failed, retrying", logger.Op("evaluation.grade"),
					logger.Int("question_position", int(input.QuestionPosition)), logger.Int("retry", retry), logger.String("reason", llmerr.Reason(cause)))
			}
			grades[i], errs[i] = llmerr.Do(ctx, policy, func(ctx context.Context) (domain.QuestionGrade, error) {
				return s.grader.GradeQuestion(ctx, input)
			})
			settled = true
			finish(grades[i], errs[i])
			if errs[i] != nil && !llmerr.Transient(errs[i]) {
				cancel()
			}
		}()
	}
	wg.Wait()
	// Report the first real failure, not the cancellations it caused.
	var first error
	for _, err := range errs {
		if err == nil {
			continue
		}
		if first == nil || (errors.Is(first, context.Canceled) && !errors.Is(err, context.Canceled)) {
			first = err
		}
	}
	if first != nil {
		return nil, first
	}
	for i, grade := range grades {
		if grade.QuestionPosition != inputs[i].QuestionPosition || len(grade.Criteria) != len(inputs[i].Criteria) {
			return nil, fmt.Errorf("grade of question %d does not match its input", inputs[i].QuestionPosition)
		}
	}
	return grades, nil
}

// buildEvaluation applies the calculator to the validated grades and assembles what is stored.
func (s *Scoring) buildEvaluation(record domain.InterviewRecord, plan gradingPlan, grades []domain.QuestionGrade, metrics []domain.ScoredMetric, policy domain.ScoringPolicy) (domain.Evaluation, error) {
	input := domain.RubricScoreInput{Weights: metrics, AssignedQuestions: record.QuestionCount}
	byPosition := make(map[int32]domain.QuestionGrade, len(grades))
	for _, grade := range grades {
		points := domain.QuestionPoints{Position: grade.QuestionPosition}
		for _, c := range grade.Criteria {
			points.Criteria = append(points.Criteria, domain.CriterionPoints{
				CriterionID: c.CriterionID, MetricID: c.MetricID, MaxPoints: c.MaxPoints, Points: c.Points,
			})
		}
		input.Questions = append(input.Questions, points)
		byPosition[grade.QuestionPosition] = grade
	}
	score, err := CalculateRubricScore(input, policy)
	if err != nil {
		return domain.Evaluation{}, err
	}
	evaluation := domain.Evaluation{
		Outcome: score.Outcome, Reason: score.Reason, Overall: score.Overall,
		Metrics: metricResults(score.Metrics, metrics),
	}
	var summaries []string
	for _, q := range score.Questions {
		grade := byPosition[q.Position]
		evaluation.Questions = append(evaluation.Questions, domain.QuestionResult{Position: q.Position, Total: q.Total, Criteria: grade.Criteria, NotAsked: grade.NotAsked})
		evaluation.InjectionFlagged = evaluation.InjectionFlagged || grade.InjectionFlagged
		if position, ok := plan.coreTurn[q.Position]; ok && grade.Feedback != "" {
			evaluation.TurnFeedback = append(evaluation.TurnFeedback, domain.TurnFeedback{Position: position, Feedback: grade.Feedback})
		}
		if grade.Summary != "" {
			summaries = append(summaries, grade.Summary)
		}
	}
	if summary := textsafe.Truncate(strings.Join(summaries, " "), maxSummaryRunes); summary != "" {
		evaluation.Summary = &summary
	}
	return evaluation, nil
}

// withheldEvaluation is the stored result of a session nothing could be graded in. It still records every
// weighted metric with its weight, so the report can say what would have been measured.
func withheldEvaluation(reason domain.RubricWithheldReason, metrics []domain.ScoredMetric) domain.Evaluation {
	return domain.Evaluation{Outcome: domain.RubricWithheld, Reason: reason, Metrics: metricResults(nil, metrics)}
}

// metricResults lists every weighted metric with its weight (a nil score when no graded question assessed
// it) and every assessed metric the weights do not cover (weight 0), in a stable order.
func metricResults(assessed []domain.RubricMetricScore, weights []domain.ScoredMetric) []domain.MetricResult {
	results := make([]domain.MetricResult, 0, len(weights)+len(assessed))
	seen := make(map[uuid.UUID]bool, len(weights))
	scores := make(map[uuid.UUID]domain.RubricMetricScore, len(assessed))
	for _, m := range assessed {
		scores[m.MetricID] = m
	}
	for _, w := range weights {
		result := domain.MetricResult{MetricID: w.MetricID, Weight: w.Weight}
		if m, ok := scores[w.MetricID]; ok {
			score := m.Score
			result.Score, result.Questions = &score, m.Questions
		}
		results = append(results, result)
		seen[w.MetricID] = true
	}
	for _, m := range assessed {
		if !seen[m.MetricID] {
			score := m.Score
			results = append(results, domain.MetricResult{MetricID: m.MetricID, Score: &score, Questions: m.Questions})
		}
	}
	sort.SliceStable(results, func(i, j int) bool { return compareIDs(results[i].MetricID, results[j].MetricID) < 0 })
	return results
}

// redactionNames are the names removed from the text of a grading call before it goes to the provider
// (KAN-298): the Candidate's own name. The grader matches the full name and each part of it.
func redactionNames(record domain.InterviewRecord) []string {
	if name := strings.TrimSpace(record.CandidateName); name != "" {
		return []string{name}
	}
	return nil
}
