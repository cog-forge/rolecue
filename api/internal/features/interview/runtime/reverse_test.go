package runtime

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

// reverseFake adds the reverse-question phase to the fake sessions, the way the service runs it: the invite once,
// each reply chosen once and frozen.
type reverseFake struct {
	*fakeSessions
	mu      sync.Mutex
	state   domain.ReverseState
	replies int
}

func newReverseFake(questions ...string) *reverseFake {
	return &reverseFake{fakeSessions: newFakeSessions(domain.TypePractice, questions...), state: domain.ReverseState{Limit: 2}}
}

func (r *reverseFake) ReverseTurn(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (*domain.ReverseTurn, error) {
	session, err := r.Get(ctx, candidateID, role, id)
	if err != nil {
		return nil, err
	}
	if session.CompletedAt != nil {
		return nil, domain.ErrInterviewCompleted
	}
	if session.AnsweredCount < session.QuestionCount {
		return nil, nil
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.state.InvitedAt == nil {
		now := time.Now()
		r.state.InvitedAt = &now
	}
	if p := r.state.Pending(); p != nil {
		r.replies++
		reply := "Reply to " + p.Question + "."
		r.state.Exchanges[len(r.state.Exchanges)-1].Reply = &reply
	}
	text, final := domain.ReverseTurnText(r.state)
	next := len(r.state.Exchanges) + 1
	return &domain.ReverseTurn{Position: domain.ReversePosition(session.AnsweredTurns, next), Index: min(next, r.state.Limit),
		Limit: r.state.Limit, Text: text, Final: final}, nil
}

func (r *reverseFake) AskReverse(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, position int32, question string) (bool, error) {
	session, err := r.Get(ctx, candidateID, role, id)
	if err != nil {
		return false, err
	}
	if !domain.ReverseQuestionValid(question) {
		return false, domain.ErrReverseQuestionInvalid
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	seq := int(position - session.AnsweredTurns)
	if seq >= 1 && seq <= len(r.state.Exchanges) {
		return true, nil
	}
	if next, open := r.state.NextSeq(); !open || seq != next {
		return false, domain.ErrTurnConflict
	}
	r.state.Exchanges = append(r.state.Exchanges, domain.ReverseExchange{Seq: seq, Question: strings.TrimSpace(question)})
	return false, nil
}

func (r *reverseFake) replyCount() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.replies
}

// reverseRoom connects to a one-question practice session with the phase and answers the question, which opens
// the phase. It returns the client and the invite turn.
func reverseRoom(t *testing.T) (*harness, *reverseFake, *client, InterviewerTurn) {
	t.Helper()
	sessions := newReverseFake("Tell me about yourself.")
	h := serve(t, sessions)
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: 1, Text: "I build APIs."})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	return h, sessions, c, c.nextQuestion()
}

// ask sends a typed reverse question and returns its acknowledgement and the interviewer's next turn.
func (c *client) ask(id string, position int32, question string) (AnswerAccepted, InterviewerTurn) {
	c.t.Helper()
	c.listen("played-"+id, position)
	c.send(TypeAnswerText, id, AnswerText{Position: position, Text: question})
	c.expectState(StateProcessing)
	var accepted AnswerAccepted
	c.expect(TypeAnswerAccepted, &accepted)
	return accepted, c.nextQuestion()
}

func TestLiveReverse_InviteAfterTheLastAnswer(t *testing.T) {
	_, _, _, invite := reverseRoom(t)
	if invite.Kind != "reverse" || invite.Position != 2 || invite.QuestionNumber != 0 || invite.Text != domain.ReverseInvite ||
		invite.Reverse == nil || invite.Reverse.Index != 1 || invite.Reverse.Limit != 2 || invite.Reverse.Final {
		t.Fatalf("invite = %+v (reverse %+v)", invite, invite.Reverse)
	}
}

func TestLiveReverse_TwoQuestionsThenCompletionOnPlayed(t *testing.T) {
	_, sessions, c, _ := reverseRoom(t)
	accepted, reply := c.ask("q1", 2, "What does the team do?")
	if !accepted.Reverse || accepted.Duplicate || accepted.Transcript == nil || *accepted.Transcript != "What does the team do?" || accepted.AnsweredCount != 1 {
		t.Fatalf("accepted = %+v", accepted)
	}
	if reply.Kind != "reverse" || reply.Position != 3 || reply.Text != "Reply to What does the team do?. Anything else?" || reply.Reverse.Index != 2 || reply.Reverse.Final {
		t.Fatalf("reply = %+v", reply)
	}
	_, last := c.ask("q2", 3, "How are reviews done?")
	if !last.Reverse.Final || strings.Contains(last.Text, domain.ReverseContinue) {
		t.Fatalf("last = %+v", last)
	}
	c.send(TypeTurnPlayed, "played-last", TurnPlayed{Position: last.Position})
	c.expectState(StateCompleted)
	c.expect(TypeSessionCompleted, nil)
	c.expectClose(websocket.CloseNormalClosure)
	if _, _, completes := sessions.counts(); completes != 1 || sessions.replyCount() != 2 {
		t.Fatalf("completes %d, replies %d", completes, sessions.replyCount())
	}
}

func TestLiveReverse_DoneCompletes(t *testing.T) {
	_, sessions, c, invite := reverseRoom(t)
	c.send(TypeReverseDone, "done-1", ReverseDone{Position: invite.Position})
	c.expectState(StateCompleted)
	c.expect(TypeSessionCompleted, nil)
	c.expectClose(websocket.CloseNormalClosure)
	if _, _, completes := sessions.counts(); completes != 1 {
		t.Fatalf("completes %d", completes)
	}
}

// endedReverse stamps the completed end reason on Complete, as the service does, so the closing line has a reason.
type endedReverse struct{ *reverseFake }

func (e endedReverse) Complete(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (domain.Session, error) {
	session, err := e.reverseFake.Complete(ctx, candidateID, role, id)
	reason := domain.EndCompleted
	session.EndReason = &reason
	return session, err
}

// The phase ends with the KAN-415 closing line, said before session.completed, and clarify is refused on its turns.
func TestLiveReverse_DoneSaysTheClosingLine(t *testing.T) {
	h := serve(t, endedReverse{newReverseFake("Tell me about yourself.")}, withClosing(closingDraws(0)))
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: 1, Text: "I build APIs."})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	invite := c.nextQuestion()
	c.send(TypeClarify, "clarify-1", Clarify{Position: invite.Position})
	c.expectError(CodeInvalidState)
	c.send(TypeReverseDone, "done-1", ReverseDone{Position: invite.Position})
	closing := false
	for _, msg := range c.untilClosed() {
		if msg.Type == TypeInterviewerTurn {
			var turn InterviewerTurn
			if err := json.Unmarshal(msg.Data, &turn); err != nil {
				t.Fatal(err)
			}
			if turn.Kind == KindClosing {
				closing = true
				if turn.Position != invite.Position+1 {
					t.Fatalf("closing position %d, want %d (after the reverse turn)", turn.Position, invite.Position+1)
				}
			}
		}
		if msg.Type == TypeSessionCompleted && !closing {
			t.Fatal("session.completed came before the closing line")
		}
	}
	if !closing {
		t.Fatalf("no closing line: %s", c.types())
	}
}

func TestLiveReverse_DuplicateAndSkip(t *testing.T) {
	_, sessions, c, _ := reverseRoom(t)
	c.ask("q1", 2, "What does the team do?")
	c.send(TypeAnswerText, "q1-again", AnswerText{Position: 2, Text: "What does the team do?"})
	var again AnswerAccepted
	c.expect(TypeAnswerAccepted, &again)
	if !again.Duplicate || !again.Reverse || sessions.replyCount() != 1 {
		t.Fatalf("again = %+v, replies %d", again, sessions.replyCount())
	}
	c.listen("played-skip", 3)
	c.send(TypeAnswerSkip, "skip-1", AnswerSkip{Position: 3})
	if e := c.expectError(CodeInvalidState); !strings.Contains(e.Message, "reverse.done") {
		t.Fatalf("skip error = %+v", e)
	}
}

func TestLiveReverse_ReconnectResendsTheStoredTurn(t *testing.T) {
	h, sessions, c, _ := reverseRoom(t)
	_, reply := c.ask("q1", 2, "What does the team do?")
	_ = c.ws.Close()
	again, sync, turn := h.connect()
	defer func() { _ = again.ws.Close() }()
	if turn.Text != reply.Text || turn.Position != reply.Position || turn.Kind != "reverse" || sync.Position == nil || *sync.Position != reply.Position {
		t.Fatalf("restored turn %+v, sync %+v", turn, sync)
	}
	if sessions.replyCount() != 1 {
		t.Fatalf("the reply was chosen again: %d", sessions.replyCount())
	}
}

func TestLiveReverse_SpokenQuestionIsConfirmed(t *testing.T) {
	sessions := newReverseFake("Tell me about yourself.")
	transcriber := NewFakeTranscriber()
	h := serve(t, sessions, withTranscriber(transcriber))
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: 1, Text: "I build APIs."})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	invite := c.nextQuestion()
	c.listen("played-invite", invite.Position)
	transcriber.SetText("Do you allow remote work?")
	c.send(TypeAnswerAudio, "r1", AnswerAudio{Position: invite.Position, Chunk: 0, Final: true, MimeType: "audio/webm", Audio: webm("q")})
	draft := c.draft("r1")
	if draft.Position != invite.Position || draft.Take != 1 || draft.Transcript != "Do you allow remote work?" {
		t.Fatalf("draft = %+v", draft)
	}
	accepted := c.confirm("c1", draft.Position, draft.Take)
	if !accepted.Reverse || accepted.Transcript == nil || *accepted.Transcript != "Do you allow remote work?" {
		t.Fatalf("accepted = %+v", accepted)
	}
	if reply := c.nextQuestion(); reply.Kind != "reverse" || !strings.HasPrefix(reply.Text, "Reply to Do you allow remote work?") {
		t.Fatalf("reply = %+v", reply)
	}
}

func TestLiveReverse_WithoutThePhaseCompletesAsBefore(t *testing.T) {
	sessions := newFakeSessions(domain.TypePractice, "Tell me about yourself.")
	h := newHarness(t, sessions)
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	c.send(TypeAnswerText, "answer-1", AnswerText{Position: 1, Text: "I build APIs."})
	c.expectState(StateProcessing)
	c.expect(TypeAnswerAccepted, nil)
	c.expectState(StateTransitioning)
	c.expectState(StateCompleted)
	c.expect(TypeSessionCompleted, nil)
}
