package service

import (
	"context"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	kd "github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// ReverseAnswerer answers a Candidate's reverse question (KAN-416): the knowledge service. It never fails: every
// problem is its fixed line.
type ReverseAnswerer interface {
	AnswerRecruitment(ctx context.Context, payer, postingID uuid.UUID, question string) kd.Answer
	AnswerPractice(ctx context.Context, payer uuid.UUID, roleTitle, question string) kd.Answer
	HasPostingDocuments(ctx context.Context, postingID uuid.UUID) (bool, error)
}

// ReverseReply is a chosen reply as stored.
type ReverseReply struct {
	Text        string
	Source      string
	FixedReason string
	Citations   []uuid.UUID
}

// ReverseRepository stores the phase. It is implemented by the interview repository.
type ReverseRepository interface {
	ReverseState(ctx context.Context, id uuid.UUID) (domain.ReverseState, error)
	InviteReverse(ctx context.Context, id uuid.UUID) (time.Time, error)
	InsertReverseQuestion(ctx context.Context, id uuid.UUID, seq int, question string) (bool, error)
	SetReverseReply(ctx context.Context, id uuid.UUID, seq int, reply ReverseReply) (bool, error)
	ReverseContext(ctx context.Context, id uuid.UUID) (postingID *uuid.UUID, roleTitle string, err error)
}

type reversePhase struct {
	repo     ReverseRepository
	answerer ReverseAnswerer
	limit    int
}

// SetReverse turns the reverse-question phase on with at most limit questions; 0 or a nil answerer keeps it off.
// The repository must implement ReverseRepository (the interview repository does).
func (s *Service) SetReverse(answerer ReverseAnswerer, limit int) {
	repo, ok := s.repository.(ReverseRepository)
	if !ok || answerer == nil {
		s.reverse = nil
		return
	}
	s.reverse = &reversePhase{repo: repo, answerer: answerer, limit: limit}
}

// ReverseTurn is the live engine's step after the last core question and its follow-ups: the current turn of the
// reverse-question phase, or nil when the session has no phase and should complete. It freezes the invite once,
// and chooses and freezes the reply of a question still waiting for one, so a reconnect never chooses again. A
// deadline reached before the invite ends the session as timed out; reached during the phase, as completed.
func (s *Service) ReverseTurn(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (*domain.ReverseTurn, error) {
	session, state, err := s.reverseSession(ctx, candidateID, role, id)
	if err != nil || state == nil {
		return nil, err
	}
	if s.timeUp(session) {
		cause := domain.EndTimeLimit
		if state.InvitedAt != nil {
			cause = domain.EndByCandidate
		}
		if _, err := s.end(ctx, domain.EndParams{CandidateID: candidateID, ID: id, Cause: cause}); err != nil {
			return nil, err
		}
		return nil, domain.ErrInterviewCompleted
	}
	if state.InvitedAt == nil {
		ok, err := s.reverseEligible(ctx, session)
		if err != nil || !ok {
			return nil, err
		}
		at, err := s.reverse.repo.InviteReverse(ctx, id)
		if err != nil {
			return nil, err
		}
		state.InvitedAt = &at
	}
	if pending := state.Pending(); pending != nil {
		if err := s.replyReverse(ctx, candidateID, session, *pending); err != nil {
			return nil, err
		}
		if *state, err = s.reverse.repo.ReverseState(ctx, id); err != nil {
			return nil, err
		}
		state.Limit = s.reverse.limit
	}
	text, final := domain.ReverseTurnText(*state)
	next := len(state.Exchanges) + 1
	return &domain.ReverseTurn{
		Position: domain.ReversePosition(session.AnsweredTurns, next), Index: min(next, state.Limit),
		Limit: state.Limit, Text: text, Final: final,
	}, nil
}

// AskReverse stores the Candidate's reverse question for the open position, once. duplicate is true when that
// question was already stored (a resent confirm); nothing changes then. The reply is chosen by the next ReverseTurn.
func (s *Service) AskReverse(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, position int32, question string) (bool, error) {
	session, state, err := s.reverseSession(ctx, candidateID, role, id)
	if err != nil {
		return false, err
	}
	if state == nil {
		return false, domain.ErrTurnConflict
	}
	if !domain.ReverseQuestionValid(question) {
		return false, domain.ErrReverseQuestionInvalid
	}
	seq := int(position - session.AnsweredTurns)
	if seq >= 1 && seq <= len(state.Exchanges) {
		return true, nil
	}
	next, open := state.NextSeq()
	if !open || seq != next {
		return false, domain.ErrTurnConflict
	}
	inserted, err := s.reverse.repo.InsertReverseQuestion(ctx, id, seq, strings.TrimSpace(question))
	if err != nil {
		return false, err
	}
	return !inserted, nil
}

// reverseSession reads the session and its phase for its Candidate. state is nil when the phase cannot apply: it
// is off, or core questions remain.
func (s *Service) reverseSession(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (domain.Session, *domain.ReverseState, error) {
	if role != candidateRole {
		return domain.Session{}, nil, apperror.New(apperror.CodeForbidden, "only candidates can take interviews")
	}
	session, err := s.repository.Get(ctx, candidateID, id)
	if err != nil {
		return domain.Session{}, nil, err
	}
	if session.CompletedAt != nil {
		return session, nil, domain.ErrInterviewCompleted
	}
	if s.reverse == nil || session.AnsweredCount < session.QuestionCount {
		return session, nil, nil
	}
	state, err := s.reverse.repo.ReverseState(ctx, id)
	if err != nil {
		return session, nil, err
	}
	state.Limit = s.reverse.limit
	if state.InvitedAt == nil && state.Limit <= 0 {
		return session, nil, nil
	}
	return session, &state, nil
}

func (s *Service) reverseEligible(ctx context.Context, session domain.Session) (bool, error) {
	hasDocuments := false
	if session.Type == domain.TypeRecruitment {
		postingID, _, err := s.reverse.repo.ReverseContext(ctx, session.ID)
		if err != nil || postingID == nil {
			return false, err
		}
		if hasDocuments, err = s.reverse.answerer.HasPostingDocuments(ctx, *postingID); err != nil {
			return false, err
		}
	}
	return domain.ReverseEligible(domain.EndByCandidate, session.AnsweredCount, session.QuestionCount, session.Type,
		s.reverse.limit, hasDocuments), nil
}

// replyReverse chooses the reply of a stored question and freezes it. In practice the Candidate's daily AI budget
// pays for the model call; in a recruitment interview nobody's personal budget does. A reply another socket froze first wins.
func (s *Service) replyReverse(ctx context.Context, candidateID uuid.UUID, session domain.Session, pending domain.ReverseExchange) error {
	postingID, roleTitle, err := s.reverse.repo.ReverseContext(ctx, session.ID)
	if err != nil {
		return err
	}
	var answer kd.Answer
	if session.Type == domain.TypeRecruitment && postingID != nil {
		// The company paid for this interview, so the Candidate's own daily budget does not (the same rule as
		// follow-ups and signals); the reverse-question limit of the session bounds the calls.
		answer = s.reverse.answerer.AnswerRecruitment(ctx, uuid.Nil, *postingID, pending.Question)
	} else {
		answer = s.reverse.answerer.AnswerPractice(ctx, candidateID, roleTitle, pending.Question)
	}
	_, err = s.reverse.repo.SetReverseReply(context.WithoutCancel(ctx), session.ID, pending.Seq, ReverseReply{
		Text: answer.Text, Source: answer.Source, FixedReason: answer.FixedReason, Citations: answer.Citations,
	})
	return err
}

// reverseInvited reports whether the session is in its reverse-question phase; a deadline reached then ends it as
// completed, because every core question was answered.
func (s *Service) reverseInvited(ctx context.Context, id uuid.UUID) bool {
	repo, ok := s.repository.(ReverseRepository)
	if !ok {
		return false
	}
	state, err := repo.ReverseState(ctx, id)
	return err == nil && state.InvitedAt != nil
}
