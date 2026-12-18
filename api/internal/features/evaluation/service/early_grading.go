package service

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmerr"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/google/uuid"
)

const (
	// earlyGradingLimit bounds the early grading calls of the whole process (KAN-393). When it is full a question
	// is not queued: the end of its session grades it, as before.
	earlyGradingLimit = 8
	// earlyGradingTimeout bounds one early preparation, like an evaluation run.
	earlyGradingTimeout = 2 * time.Minute
)

// errEarlyDropped settles a question the early limit had no room for.
var errEarlyDropped = errors.New("early grading limit reached")

// PrepareGrades grades, in the background, every answered core question of a running session that has no grade
// yet (KAN-393, spec/SPEC-KAN-393-grading-speed.md). The interview service calls it when a core question ended,
// so in practice it grades that question. It returns at once and never fails: the grades are kept in the
// in-process cache, and Evaluate uses them, or joins a call still running, when the session ends. A question it
// could not grade (a failure, a timeout, a full limit, a restart) is graded by Evaluate as before. It never
// writes the evaluation status. The same plan as Evaluate's is built, so a grade is only reused for a
// byte-identical input.
func (s *Scoring) PrepareGrades(ctx context.Context, interviewID uuid.UUID) {
	ctx, cancel := context.WithTimeout(aiusage.WithInterview(context.WithoutCancel(ctx), interviewID), earlyGradingTimeout)
	s.earlyRunning.Add(1)
	go func() {
		defer s.earlyRunning.Add(-1)
		defer cancel()
		// The context ends only after every grading call this preparation started.
		var calls sync.WaitGroup
		defer calls.Wait()
		defer func() {
			if recovered := recover(); recovered != nil {
				s.earlyFailed(ctx, interviewID, 0, fmt.Errorf("prepare panicked (%T)", recovered))
			}
		}()
		inputs, err := s.earlyInputs(ctx, interviewID)
		if err != nil {
			s.earlyFailed(ctx, interviewID, 0, err)
			return
		}
		for _, input := range inputs {
			finish, started := s.graded.begin(interviewID, input)
			if !started {
				continue
			}
			select {
			case s.early <- struct{}{}:
			default:
				finish(domain.QuestionGrade{}, errEarlyDropped)
				logger.FromContext(ctx).Info("early question grade dropped", logger.Op("evaluation.prepare"),
					logger.String("interview_id", interviewID.String()), logger.Int("question_position", int(input.QuestionPosition)),
					logger.String("reason", "limit"))
				continue
			}
			s.earlyRunning.Add(1)
			calls.Add(1)
			go func() {
				defer calls.Done()
				s.gradeEarly(ctx, interviewID, input, finish)
			}()
		}
	}()
}

// earlyInputs is the plan Evaluate would build now, or nothing when the evaluation already completed.
func (s *Scoring) earlyInputs(ctx context.Context, interviewID uuid.UUID) ([]domain.QuestionGradeInput, error) {
	record, err := s.repository.InterviewRecord(ctx, interviewID)
	if err != nil {
		return nil, err
	}
	if record.EvaluationStatus == domain.EvaluationCompleted {
		return nil, nil
	}
	turns, err := s.repository.InterviewTurns(ctx, interviewID)
	if err != nil {
		return nil, err
	}
	questions, err := s.repository.GradingQuestions(ctx, interviewID)
	if err != nil {
		return nil, err
	}
	plan, err := planGrading(turns, questions, redactionNames(record), endReason(record))
	if err != nil {
		return nil, err
	}
	return plan.inputs, nil
}

// gradeEarly grades one question with the same retry as Evaluate and settles its cache entry.
func (s *Scoring) gradeEarly(ctx context.Context, interviewID uuid.UUID, input domain.QuestionGradeInput, finish func(domain.QuestionGrade, error)) {
	defer s.earlyRunning.Add(-1)
	defer func() { <-s.early }()
	started := time.Now()
	var grade domain.QuestionGrade
	err := errGradeUnfinished
	defer func() {
		// The panic value is not kept: it can carry the answer text the grader was given.
		if recovered := recover(); recovered != nil {
			err = fmt.Errorf("grader panicked (%T)", recovered)
		}
		finish(grade, err)
		if err != nil {
			s.earlyFailed(ctx, interviewID, input.QuestionPosition, err)
			return
		}
		logger.FromContext(ctx).Info("early question grade ready", logger.Op("evaluation.prepare"),
			logger.String("interview_id", interviewID.String()), logger.Int("question_position", int(input.QuestionPosition)),
			logger.Duration("duration", time.Since(started)))
	}()
	grade, err = llmerr.Do(ctx, s.retry, func(ctx context.Context) (domain.QuestionGrade, error) {
		return s.grader.GradeQuestion(ctx, input)
	})
	if err == nil && (grade.QuestionPosition != input.QuestionPosition || len(grade.Criteria) != len(input.Criteria)) {
		err = fmt.Errorf("grade of question %d does not match its input", input.QuestionPosition)
	}
}

// earlyFailed logs an early failure by class only (never answer, rubric or model text). The end grades again.
func (s *Scoring) earlyFailed(ctx context.Context, interviewID uuid.UUID, position int32, err error) {
	reason := llmerr.Reason(err)
	switch {
	case reason != "":
	case IsInvalidGrade(err):
		reason = "invalid_output"
	case errors.Is(err, context.DeadlineExceeded):
		reason = "timeout"
	default:
		reason = "error"
	}
	logger.FromContext(ctx).Warn("early question grade failed", logger.Op("evaluation.prepare"),
		logger.String("interview_id", interviewID.String()), logger.Int("question_position", int(position)),
		logger.String("reason", reason))
}

// earlyIdle reports whether no early preparation or grading call is running.
func (s *Scoring) earlyIdle() bool { return s.earlyRunning.Load() == 0 }
