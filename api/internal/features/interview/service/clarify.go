package service

import (
	"context"
	"errors"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// Clarifier rephrases an open practice question with one call to the live-interviewer model (KAN-414,
// spec/SPEC-KAN-414-clarify-question.md). Implementations must honour ctx and apply the leak guards
// (domain.ValidateRephrase); the service bounds the call either way.
type Clarifier interface {
	Clarify(ctx context.Context, in domain.ClarifyInput) (domain.Rephrase, error)
}

// ClarifyStore is the part of the repository that clarifying needs. It is optional so that the Repository
// contract the other interview features share stays as it is: a repository without it answers every Clarify with
// the original question.
type ClarifyStore interface {
	// ClarifyContext reads what the open question needs: the session type, the role title, the approved
	// explanation (core questions only), the guard material and the rephrasings stored for the position.
	ClarifyContext(ctx context.Context, candidateID, id uuid.UUID, question domain.AskedQuestion) (domain.ClarifyContext, error)
	// AppendRephrase stores a rephrasing under the session lock when both caps still allow it. It returns the
	// rephrasings of the position and whether the text was stored.
	AppendRephrase(ctx context.Context, candidateID, id uuid.UUID, position int32, text string, perQuestion, perSession int32) ([]string, bool, error)
}

// clarifyTimeout bounds one rephrasing: the live route's own budget is 5 s, this is the backstop.
const clarifyTimeout = 8 * time.Second

// SetClarifier sets the model that rephrases practice questions. Nil leaves practice answering Clarify with the
// original question. Set it before the service serves requests.
func (s *Service) SetClarifier(clarifier Clarifier) {
	s.clarifier = clarifier
}

// clarifyCaps are the Admin caps on model rephrasings, read when a Clarify arrives.
func (s *Service) clarifyCaps(ctx context.Context) (perQuestion, perSession int32) {
	if s.live != nil {
		v := s.live.Current(ctx)
		return v.ClarificationsPerQuestion, v.ClarificationsPerSession
	}
	return 2, 8
}

// Clarify answers the Candidate's request to have the open question explained. It never writes a turn or an
// answer and never changes the session's position. Practice rephrases with the model under the Admin caps;
// recruitment plays the explanation the recruiter approved for a core question; anything else is the original
// question again. A failure of the model is not an error: the Candidate gets the original question.
// ask is the Candidate's own words when they interrupted by voice (KAN-419), empty for a button press; only a
// practice rephrasing uses it.
func (s *Service) Clarify(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, question domain.AskedQuestion, ask string) (domain.Clarification, error) {
	if role != candidateRole {
		return domain.Clarification{}, apperror.New(apperror.CodeForbidden, "only candidates can ask for a clarification")
	}
	store, ok := s.repository.(ClarifyStore)
	if !ok {
		return domain.Clarification{Mode: domain.ClarifyOriginal, Reason: domain.ClarifyNoText}, nil
	}
	read, err := store.ClarifyContext(ctx, candidateID, id, question)
	if err != nil {
		return domain.Clarification{}, err
	}
	result := s.clarification(ctx, store, candidateID, id, question, read, ask)
	logger.FromContext(ctx).Info("interview clarification",
		logger.Op("interview.clarify"),
		logger.String("interview_id", id.String()),
		logger.Int("position", int(question.Position)),
		logger.String("mode", string(result.Mode)),
		logger.String("reason", string(result.Reason)),
		logger.Any("voice", ask != ""),
	)
	return result, nil
}

// VoiceInterruptEnabled reports whether the Admin turned voice interruption on (KAN-419). Without a settings
// source it is off, its default.
func (s *Service) VoiceInterruptEnabled(ctx context.Context) bool {
	return s.live != nil && s.live.Current(ctx).VoiceInterrupt
}

func intPtr(v int) *int { return &v }

func (s *Service) clarification(ctx context.Context, store ClarifyStore, candidateID, id uuid.UUID, question domain.AskedQuestion, read domain.ClarifyContext, ask string) domain.Clarification {
	if read.Type == domain.TypeRecruitment {
		// Recruitment plays only what the recruiter approved, for a core question; no model text reaches it.
		if question.Kind == domain.TurnCore && read.Approved != "" {
			return domain.Clarification{Mode: domain.ClarifyApproved, Text: read.Approved}
		}
		return domain.Clarification{Mode: domain.ClarifyOriginal, Reason: domain.ClarifyNoText}
	}
	perQuestion, perSession := s.clarifyCaps(ctx)
	remBefore := domain.ClarifyRemaining(len(read.Earlier), read.InSession, perQuestion, perSession)
	replay := func(reason domain.ClarifyReason, rem int) domain.Clarification {
		if n := len(read.Earlier); n > 0 {
			return domain.Clarification{
				Mode:      domain.ClarifyRephrased,
				Reason:    reason,
				Text:      read.Earlier[n-1],
				Remaining: intPtr(rem),
			}
		}
		return domain.Clarification{Mode: domain.ClarifyOriginal, Reason: reason, Remaining: intPtr(rem)}
	}
	if !domain.ClarifyRephraseAllowed(len(read.Earlier), read.InSession, perQuestion, perSession) {
		if len(read.Earlier) > 0 {
			return replay(domain.ClarifyCapReached, 0)
		}
		return domain.Clarification{Mode: domain.ClarifyOriginal, Reason: domain.ClarifyNoText, Remaining: intPtr(0)}
	}
	if s.clarifier == nil {
		return replay(domain.ClarifyModelUnavailable, remBefore)
	}
	work, cancel := context.WithTimeout(ctx, clarifyTimeout)
	defer cancel()
	reply, err := s.clarifier.Clarify(work, domain.ClarifyInput{
		Question: question.Text, Kind: question.Kind, RoleTitle: read.RoleTitle, Earlier: read.Earlier, Guard: read.Guard, Ask: ask,
	})
	if err != nil {
		level := logger.FromContext(ctx).Warn
		if errors.Is(err, domain.ErrInvalidRephrase) {
			level = logger.FromContext(ctx).Info
		}
		level("interview clarification failed", logger.Op("interview.clarify"), logger.Cause(err))
		return replay(domain.ClarifyModelUnavailable, remBefore)
	}
	if reply.OffTopic {
		// Not about the question: the interviewer finishes it. Nothing is stored, so it costs no count.
		return domain.Clarification{Mode: domain.ClarifyOriginal, Reason: domain.ClarifyOffTopic, Remaining: intPtr(remBefore)}
	}
	text := reply.Text
	texts, stored, err := store.AppendRephrase(ctx, candidateID, id, question.Position, text, perQuestion, perSession)
	switch {
	case err != nil:
		logger.FromContext(ctx).Warn("interview clarification not stored", logger.Op("interview.clarify"), logger.Cause(err))
		return replay(domain.ClarifyModelUnavailable, remBefore)
	case !stored:
		// A cap was reached by another request under the session lock: the stored text answers.
		if n := len(texts); n > 0 {
			return domain.Clarification{
				Mode:      domain.ClarifyRephrased,
				Reason:    domain.ClarifyCapReached,
				Text:      texts[n-1],
				Remaining: intPtr(0),
			}
		}
		return domain.Clarification{Mode: domain.ClarifyOriginal, Reason: domain.ClarifyNoText, Remaining: intPtr(0)}
	}
	remAfter := domain.ClarifyRemaining(len(texts), read.InSession+1, perQuestion, perSession)
	return domain.Clarification{Mode: domain.ClarifyRephrased, Text: text, Remaining: intPtr(remAfter)}
}
