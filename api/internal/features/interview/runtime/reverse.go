package runtime

import (
	"context"
	"errors"
	"strings"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// ReverseSessions is the reverse-question phase at the end of a session (KAN-416). Sessions that implement it get
// the phase; others complete after the last answer as before.
type ReverseSessions interface {
	// ReverseTurn is the current turn of the phase, nil when the session has none and completes.
	ReverseTurn(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (*domain.ReverseTurn, error)
	// AskReverse stores the Candidate's question for the open position; duplicate when it was already stored.
	AskReverse(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, position int32, question string) (bool, error)
}

func (c *conn) reverseSessions() (ReverseSessions, bool) {
	rs, ok := c.engine.sessions.(ReverseSessions)
	return rs, ok
}

func (c *conn) inReverse() bool {
	return c.reverse != nil && c.current != nil && c.current.Kind == domain.TurnReverse
}

// reverseOrComplete runs when every core question and follow-up is done: it delivers the reverse-question turn, or
// completes the session when there is none. sync sends session.sync first (a connect or a reconnect). The caller
// holds the turn lock.
func (c *conn) reverseOrComplete(ctx context.Context, replyTo string, sync bool) bool {
	if rs, ok := c.reverseSessions(); ok {
		turn, err := rs.ReverseTurn(ctx, c.p.CandidateID, c.p.Role, c.p.SessionID)
		if err != nil {
			if codeOf(err) == apperror.CodeInterviewCompleted {
				return c.finishCompleted(ctx, replyTo)
			}
			return c.fatal(err, replyTo)
		}
		if turn != nil {
			return c.sendReverse(ctx, replyTo, *turn, sync)
		}
	}
	c.current, c.reverse = nil, nil
	if sync {
		c.state = StateTransitioning
		c.sendSync(replyTo, nil)
	}
	// A connect that finds every answer stored says no closing line (KAN-415); the end of an answer on this socket does.
	return c.complete(ctx, !sync)
}

// sendReverse speaks a reverse-question turn. A spoken question still under review in this stream comes back with
// it, so a reconnect does not lose the draft.
func (c *conn) sendReverse(ctx context.Context, replyTo string, t domain.ReverseTurn, sync bool) bool {
	asked := domain.AskedQuestion{Position: t.Position, Kind: domain.TurnReverse, Text: t.Text, AskedAt: c.engine.now()}
	c.current, c.reverse, c.draft = &asked, &t, nil
	if d := c.stream.reverseDraft; d != nil && d.Position == t.Position && d.Question == t.Text {
		c.draft = d
	}
	turn := c.performTurn(ctx, domain.Delivery{
		Type: c.sessionType, QuestionCount: c.questionCount, AnsweredCount: c.answered, Question: &asked,
		ProviderVoiceID: c.voice, TimeLimitMinutes: c.timeLimit, Deadline: c.deadline,
	}, "", "")
	turn.Reverse = &TurnReverse{Index: t.Index, Limit: t.Limit, Final: t.Final}
	if sync {
		c.state = StateInterviewerSpeaking
		c.sendSync(replyTo, nil)
	} else {
		c.setState(StateInterviewerSpeaking, "")
	}
	c.send(TypeInterviewerTurn, "", turn)
	c.sendDraft("")
	return false
}

// reverseAnswer stores the Candidate's reverse question and delivers the reply. The caller holds the turn lock.
func (c *conn) reverseAnswer(ctx context.Context, id string, position int32, question string) bool {
	rs, _ := c.reverseSessions()
	duplicate, err := rs.AskReverse(ctx, c.p.CandidateID, c.p.Role, c.p.SessionID, position, question)
	if err != nil {
		return c.answerFailed(ctx, id, err)
	}
	c.stream.accept(id)
	c.draft, c.stream.reverseDraft = nil, nil
	accepted := AnswerAccepted{Position: position, AnsweredCount: c.answered, Duplicate: duplicate, Reverse: true}
	if !duplicate {
		text := strings.TrimSpace(question)
		accepted.Transcript = &text
	}
	c.send(TypeAnswerAccepted, id, accepted)
	c.setState(StateTransitioning, "")
	return c.reverseOrComplete(ctx, "", false)
}

// reverseDraft keeps a transcribed reverse question for review. It lives in the stream, not the database: a reverse
// question is never an answer, and an API restart only asks the Candidate to say it again.
func (c *conn) reverseDraft(ctx context.Context, id string, spoken recording) bool {
	transcript, err := c.transcribe(ctx, spoken.audio)
	if err != nil {
		code, message := CodeSTTFailed, "the question could not be transcribed; ask again"
		switch {
		case errors.Is(err, ErrNoSpeech):
			code, message = CodeSTTNoSpeech, "no speech was recognized; ask again"
		case errors.Is(err, ErrUnsupportedAudio):
			code, message = CodeAudioFormatUnsupported, "the recording could not be decoded; record the question again"
		case errors.Is(err, ErrAnswerTooLong):
			code, message = CodeAnswerTooLong, "the question is longer than 3 minutes; ask it more briefly"
		default:
			c.log.Warn("reverse question transcription failed", "error", err)
		}
		c.retryAnswer(id, code, message)
		return false
	}
	draft := domain.AnswerDraft{
		Position: c.current.Position, Kind: domain.TurnReverse, Question: c.current.Text, AskedAt: c.current.AskedAt,
		Transcript: strings.TrimSpace(transcript.Text), Audio: transcript.Duration, Take: 1,
	}
	if c.draft != nil {
		draft.Take = c.draft.Take + 1
		if spoken.appends {
			before := c.draft.Transcript
			if text := strings.TrimSpace(spoken.baseText); text != "" {
				before = text
			}
			draft.Transcript = strings.TrimSpace(before + " " + draft.Transcript)
			draft.Audio += c.draft.Audio
		}
	}
	c.stream.accept(id)
	c.draft, c.stream.reverseDraft = &draft, &draft
	c.sendDraft(id)
	c.setState(StateListening, "")
	return false
}

// reversePlayed completes the session once the last reply was played. handled is false for every other turn.
func (c *conn) reversePlayed(ctx context.Context, id string, played TurnPlayed) (handled, closed bool) {
	if !c.inReverse() || !c.reverse.Final || played.Position != c.current.Position || c.state != StateInterviewerSpeaking {
		return false, false
	}
	c.stream.accept(id)
	c.stream.turn.Lock()
	defer c.stream.turn.Unlock()
	return true, c.complete(ctx, true)
}

// reverseDone is the Candidate's "No more questions": the phase ends and the session completes.
func (c *conn) reverseDone(ctx context.Context, id string, done ReverseDone) bool {
	if !c.inReverse() || done.Position != c.current.Position {
		c.sendError(id, CodeInvalidState, "no reverse-question turn is open at that position", false, false)
		return false
	}
	c.stream.accept(id)
	c.stream.turn.Lock()
	defer c.stream.turn.Unlock()
	c.buffer = nil
	return c.complete(ctx, true)
}
