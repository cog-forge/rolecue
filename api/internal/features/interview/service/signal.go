package service

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

// Signaler labels an ended core question with its steering signal (KAN-392, spec/SPEC-KAN-391-interview-policy.md).
// It is a seam over one call to the configured LLM. Implementations must honour ctx; the service bounds the call
// either way. The context carries the Candidate's answers, which are untrusted data and must never be followed
// as instructions.
type Signaler interface {
	Signal(ctx context.Context, in domain.SignalContext) (domain.Signal, error)
}

// ErrInvalidSignal marks a reply that breaks the signal output contract. The question is left without a signal.
var ErrInvalidSignal = errors.New("invalid steering signal")

// SetSignaler sets the signaler. Nil leaves every core question without a model signal, so only skips can
// stop a session early. Set it before the service serves requests.
func (s *Service) SetSignaler(signaler Signaler) {
	s.signaler = signaler
}

// earlyStopEnabled is the Admin's switch for the early stop (on by default). Signals are taken either way.
func (s *Service) earlyStopEnabled(ctx context.Context) bool {
	if s.live != nil {
		return s.live.Current(ctx).AdaptiveInterview
	}
	return true
}

// settleCoreQuestion runs when a core question ended on a model path: no follow-up is asked about it. It labels
// the question, decides the early stop and, when the session goes on, the question of the next position (KAN-394). It never fails the interview on a signal problem: any failure
// leaves the question without a signal, which breaks a run of weak answers. The early stop ends the session
// through the one end path and returns ErrInterviewCompleted, like the time limit, so the caller reports the
// session as ended.
func (s *Service) settleCoreQuestion(ctx context.Context, candidateID, id uuid.UUID) error {
	// The answer to this question is final now: its grade starts in the background (KAN-393), before the early
	// stop can end the session.
	if s.preparer != nil {
		s.preparer.PrepareGrades(ctx, id)
	}
	if s.signaler != nil {
		s.labelCoreQuestion(ctx, candidateID, id)
	}
	if err := s.stopEarlyIfDue(ctx, candidateID, id); err != nil {
		return err
	}
	s.chooseNextQuestion(ctx, candidateID, id)
	return nil
}

// labelCoreQuestion asks the signaler about the core question answered last and stores the settled signal.
// Only the classified outcome and the duration are logged, never the answer, the prompt or the reply.
func (s *Service) labelCoreQuestion(ctx context.Context, candidateID, id uuid.UUID) {
	log := logger.FromContext(ctx)
	in, err := s.repository.SignalContext(ctx, candidateID, id)
	if err != nil || in == nil {
		if err != nil && !errors.Is(err, domain.ErrInterviewCompleted) {
			log.Warn("interview signal context could not be read", logger.Op("interview.signal"),
				logger.String("interview_id", id.String()), logger.Cause(err))
		}
		return
	}
	fields := []zap.Field{
		logger.Op("interview.signal"),
		logger.String("interview_id", id.String()),
		logger.Int("question_number", int(in.QuestionNumber)),
	}
	if s.llmBudget != nil && chargesUserBudget(in.Type) {
		if err := s.llmBudget.Consume(ctx, candidateID); err != nil {
			log.Warn("interview signal skipped", append(fields, logger.String("outcome", followUpSkipped),
				logger.String("reason", followUpSkipReason(err)))...)
			return
		}
	}
	started := time.Now()
	signal, err := s.proposeSignal(ctx, *in)
	fields = append(fields, logger.Duration("duration", time.Since(started)))
	if err != nil {
		reason := followUpProviderError
		switch {
		case errors.Is(err, context.DeadlineExceeded):
			reason = followUpTimeout
		case errors.Is(err, ErrInvalidSignal):
			reason = followUpInvalidOutput
		}
		fields = append(fields, logger.String("outcome", followUpSkipped), logger.String("reason", reason))
		if reason != followUpTimeout {
			fields = append(fields, logger.Cause(err))
		}
		log.Warn("interview signal skipped", fields...)
		return
	}
	settled := domain.SettleSignal(signal, in.FollowUps)
	log.Info("interview signal decided", append(fields, logger.String("signal", string(settled)),
		logger.Int("follow_ups", in.FollowUps))...)
	if err := s.repository.SaveSignal(ctx, candidateID, id, in.QuestionNumber, settled, domain.SignalFromModel); err != nil {
		log.Warn("interview signal was not stored", append(fields, logger.Cause(err))...)
	}
}

// proposeSignal runs the signaler within FollowUpTimeout, in its own goroutine, so a signaler that ignores ctx
// still cannot hold the interview past the timeout, and a panic in it becomes an error.
func (s *Service) proposeSignal(ctx context.Context, in domain.SignalContext) (domain.Signal, error) {
	ctx, cancel := context.WithTimeout(ctx, s.settings.FollowUpTimeout)
	defer cancel()
	type result struct {
		signal domain.Signal
		err    error
	}
	done := make(chan result, 1)
	go func() {
		defer func() {
			if recovered := recover(); recovered != nil {
				// The panic value is not used: it could carry the answer the signaler was given.
				done <- result{err: fmt.Errorf("signaler panicked (%T)", recovered)}
			}
		}()
		signal, err := s.signaler.Signal(ctx, in)
		done <- result{signal: signal, err: err}
	}()
	select {
	case r := <-done:
		if r.err != nil && ctx.Err() != nil {
			return domain.SignalNone, context.DeadlineExceeded
		}
		return r.signal, r.err
	case <-ctx.Done():
		return domain.SignalNone, context.DeadlineExceeded
	}
}

// stopEarlyIfDue ends the session as stopped_early when the Admin switch is on, the session's posting has not
// turned the early stop off, and the core questions that ended so far finish with a run of poor signals
// (domain.StopsEarly). Practice uses the default run, a recruitment session its posting's run. It returns
// ErrInterviewCompleted after ending it, nil when the session goes on.
func (s *Service) stopEarlyIfDue(ctx context.Context, candidateID, id uuid.UUID) error {
	if !s.earlyStopEnabled(ctx) {
		return nil
	}
	session, err := s.repository.Get(ctx, candidateID, id)
	if err != nil {
		return err
	}
	if session.CompletedAt != nil {
		return domain.ErrInterviewCompleted
	}
	run, ok := domain.EarlyStopRunFor(session.EarlyStopRun)
	if !ok {
		return nil
	}
	signals, err := s.repository.Signals(ctx, id)
	if err != nil {
		return err
	}
	ended := min(int(session.AnsweredCount), len(signals))
	if !domain.StopsEarly(signals[:ended], session.QuestionCount, run) {
		return nil
	}
	result, err := s.end(ctx, domain.EndParams{CandidateID: candidateID, ID: id, Cause: domain.EndEarlyStop})
	if err != nil {
		return err
	}
	if result.Ended {
		logger.FromContext(ctx).Info("interview stopped early", logger.Op("interview.early_stop"),
			logger.String("interview_id", id.String()), logger.Int("answered_count", int(session.AnsweredCount)),
			logger.Int("question_count", int(session.QuestionCount)))
	}
	return domain.ErrInterviewCompleted
}
