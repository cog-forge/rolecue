package runtime

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
)

// clarify explains the open question, answering a clarify command (KAN-414,
// spec/SPEC-KAN-414-clarify-question.md). Like repeat it changes no state and stores nothing: it is neither a
// question nor an answer, never moves the order or the adaptive step, and never touches the interview clock, so
// it stays possible after the time limit while the question is open. The words come from the sessions service
// (a model rephrasing, the recruiter's approved text, or the question again); the model call and the speech
// run off the run goroutine, one clarification at a time: a clarify asked again meanwhile is answered by that
// same one.
func (c *conn) clarify(ctx context.Context, id string, asked Clarify) {
	c.stream.turn.Lock()
	defer c.stream.turn.Unlock()
	// A reverse-question turn (KAN-416) is the interviewer's own reply, not a question to clarify.
	if !c.repeatable(asked.Position) || c.inReverse() {
		c.sendError(id, CodeInvalidState, "there is no open question to clarify at that position", false, false)
		return
	}
	c.stream.accept(id)
	if waiting := c.clarifying; waiting != nil && waiting.position == asked.Position {
		waiting.replyTo = id
		return
	}
	pending := &pendingRepeat{position: asked.Position, replyTo: id}
	c.clarifying = pending
	n := c.stream.clarifies
	c.stream.clarifies++
	question := *c.current
	d := domain.Delivery{Question: &question, QuestionCount: c.questionCount, Deadline: c.deadline}
	voice, engine, log, p := c.voice, c.engine, c.log, c.p
	c.offRun(ctx, func() func() {
		result := domain.Clarification{Mode: domain.ClarifyOriginal, Reason: domain.ClarifyNoText}
		if engine.clarifier != nil {
			var err error
			if result, err = engine.clarifier.Clarify(ctx, p.CandidateID, p.Role, p.SessionID, question, asked.Ask); err != nil {
				log.Warn("clarification failed, saying the question again", "error", err)
				result = domain.Clarification{Mode: domain.ClarifyOriginal, Reason: domain.ClarifyModelUnavailable}
			}
		}
		turn := newTurn(d, result.Spoken(question.Text, n))
		if voice != "" && engine.speak(ctx, log, voice, &turn) {
			// A clarification is performed the same way every time, not by the question's cue rules.
			turn.Cues = []Cue{{Kind: string(domain.CueEmotion), Name: domain.EmotionFriendly}}
		}
		reply := InterviewerClarify{
			InterviewerTurn: turn,
			Mode:            string(result.Mode),
			Reason:          string(result.Reason),
			Remaining:       result.Remaining,
		}
		return func() {
			if c.clarifying == pending {
				c.clarifying = nil
			}
			// Dropped when the question moved on: the messages that moved it told the client.
			if c.repeatable(pending.position) {
				c.send(TypeInterviewerClarify, pending.replyTo, reply)
			}
		}
	})
}
