package runtime

import (
	"context"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
)

// The closing line (KAN-415, spec/SPEC-KAN-415-transition-and-closing.md) is what the interviewer says when
// an answer ends the session as completed, timed_out or stopped_early. It is an interviewer.turn of kind
// closing, sent after the session is already ended and its evaluation started, and before the state change to
// completed and session.completed. It is presentation only: nothing is stored, no answer is taken, and a lost
// or failed line changes nothing else. It is said only by the socket that ended the session after an answer, so
// a connection to a session that already ended, and a session the Candidate left or that was abandoned, get
// the plain end and never a line a second time.

// KindClosing is the kind of the closing turn.
const KindClosing = "closing"

// closingSpeechTimeout bounds the synthesis of the closing line: after it the line goes out as text only, so
// the end of a session is never held up by speech.
const closingSpeechTimeout = 10 * time.Second

// sayClosing sends the closing turn of a session that just ended after an answer. Nothing is sent when the
// closing is off, when the end reason is unknown or has no closing (left, abandoned).
func (c *conn) sayClosing(ctx context.Context, session domain.Session) {
	if !c.engine.closing || session.EndReason == nil {
		return
	}
	line := domain.PickClosing(*session.EndReason, c.engine.intn)
	if line == "" {
		return
	}
	turn := newClosingTurn(session, line)
	if c.inReverse() {
		turn.Position = c.current.Position + 1 // after the reverse-question turns (KAN-416), which store no answer
	}
	if c.voice != "" {
		speech, cancel := context.WithTimeout(ctx, closingSpeechTimeout)
		if c.engine.speak(speech, c.log, c.voice, &turn) {
			turn.Cues = closingCues(*session.EndReason, len(strings.Fields(line)), turn.Words)
		}
		cancel()
	}
	c.send(TypeInterviewerTurn, "", turn)
}

// newClosingTurn is the closing line as a text-only turn. It sits after the stored turns and belongs to no
// core question.
func newClosingTurn(session domain.Session, line string) InterviewerTurn {
	return InterviewerTurn{
		Position: session.AnsweredTurns + 1, QuestionNumber: 0, Kind: KindClosing, QuestionCount: session.QuestionCount, Text: line,
		AudioStatus: AudioNoVoice, Visemes: []Viseme{}, BlendShapes: []BlendShapeFrame{}, Words: []WordTiming{}, Cues: []Cue{},
	}
}

// closingCues: friendly for a normal end or an early one, neutral when the time ran out, each with a nod on
// the first word. Cues only accompany spoken audio, like those of every other turn.
func closingCues(reason domain.EndReason, wordCount int, words []WordTiming) []Cue {
	emotion := domain.EmotionFriendly
	if reason == domain.EndTimedOut {
		emotion = domain.EmotionNeutral
	}
	return anchorCues([]wordCue{
		{Word: 0, Kind: domain.CueEmotion, Name: emotion},
		{Word: 0, Kind: domain.CueGesture, Name: domain.GestureNod},
	}, wordCount, words)
}
